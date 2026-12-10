<?php
declare(strict_types=1);

function election_state(): ?array
{
    $value = query("SELECT setting_value FROM settings WHERE setting_key='moderator_election'")->fetchColumn();
    return $value === false ? null : json_decode($value, true, 32, JSON_THROW_ON_ERROR);
}
function election_active(): bool { return (election_state()['status'] ?? '') === 'voting'; }
function election_decided(): bool
{
    $election = election_state();
    return ($election['status'] ?? '') === 'complete'
        && is_string($election['winner']['id'] ?? null) && $election['winner']['id'] !== ''
        && is_string($election['winner']['name'] ?? null) && $election['winner']['name'] !== '';
}
function certificate_president2_name(): string
{
    return (string)(query("SELECT setting_value FROM settings WHERE setting_key='certificate_president2_name'")->fetchColumn() ?: '');
}
function require_election_clear(array $user): void
{
    if (!$user['is_admin'] && election_active()) fail(409, 'Zuerst wird der Moderator gewählt. Bitte stimme in der App ab.');
}
function election_counts(array $election): array
{
    $counts = array_fill_keys($election['candidates'], 0);
    foreach ($election['votes'] as $candidate) $counts[$candidate]++;
    return $counts;
}
function election_voters(array $election): array
{
    // A sole candidate cannot vote for themselves and has no legal ballot.
    return array_values(array_filter(array_keys($election['people']), fn($id) => count(array_diff($election['candidates'], [$id])) > 0));
}
function public_election(?array $user): array
{
    $election = election_state();
    if (!$election) return ['status'=>'idle'];
    $counts = election_counts($election);
    $voters = election_voters($election);
    $candidates = [];
    foreach ($election['candidates'] as $id) $candidates[] = ['id'=>$id,'name'=>$election['people'][$id],'votes'=>$counts[$id]];
    usort($candidates, fn($a,$b) => ($b['votes'] <=> $a['votes']) ?: strcmp($a['name'],$b['name']));
    $uid = $user['id'] ?? '';
    return ['status'=>$election['status'],'id'=>$election['id'],'round'=>$election['round'],
        'candidates'=>$candidates,'total'=>count($voters),'voted'=>count($election['votes']),
        'remaining'=>count($voters)-count($election['votes']),
        'canVote'=>$election['status']==='voting' && in_array($uid,$voters,true) && !isset($election['votes'][$uid]),
        'hasVoted'=>isset($election['votes'][$uid]),'eligibleVoter'=>in_array($uid,$voters,true),
        'winner'=>$election['winner'], 'previousRound'=>$election['previousRound']];
}
/** Caller holds the event write lock. Never store or expose individual votes in the public state. */
function start_election(): void
{
    $event = current_event();
    if ($event['revealed'] || $event['current_id'] !== null) fail(409, 'Beende zuerst den laufenden Vortrag. Nach der Auflösung ist keine Wahl möglich.');
    if (election_state() !== null) fail(409, 'Die Moderatorwahl wurde bereits gestartet. Für einen neuen Abend nutze den Abend-Reset.');
    if (certificate_president2_name() === '') fail(409, 'Trage zuerst den Namen für das zweite Amt auf der Urkunde ein.');
    $people=[];$candidates=[];
    foreach (query('SELECT u.id,u.name,COALESCE(o.excluded,0) AS excluded FROM users u LEFT JOIN election_options o ON o.user_id=u.id LEFT JOIN test_talks t ON t.user_id=u.id WHERE u.is_admin=0 AND t.user_id IS NULL ORDER BY u.name') as $row) {
        $people[$row['id']]=$row['name'];
        if (!(bool)$row['excluded']) $candidates[]=$row['id'];
    }
    if (count($people)<2 || !$candidates) fail(409, 'Es braucht mindestens zwei echte Gäste und mindestens eine wählbare Person.');
    save_setting('moderator_election',encode(['id'=>bin2hex(random_bytes(16)),'status'=>'voting','round'=>1,
        'people'=>$people,'candidates'=>$candidates,'votes'=>new stdClass(),'winner'=>null,'previousRound'=>null]));
}
function election_check_round(array $input): array
{
    $election=election_state();
    if (!$election || $election['status']!=='voting' || ($input['electionId']??null)!==$election['id'] || ($input['round']??null)!==$election['round']) fail(409, 'Diese Wahlrunde ist nicht mehr aktuell. Bitte aktualisiere die Ansicht.');
    return $election;
}
function close_election_round(array $election): array
{
    if (!$election['votes']) fail(409, 'Ohne eine abgegebene Stimme kann die Runde nicht abgeschlossen werden.');
    $counts=election_counts($election);$most=max($counts);
    $leaders=array_keys(array_filter($counts,fn($n)=>$n===$most));
    if (count($leaders)===1) {
        $id=$leaders[0];$election['status']='complete';
        $election['winner']=['id'=>$id,'name'=>$election['people'][$id]];
    } else {
        $election['previousRound']=['round'=>$election['round'],'votes'=>$most,'leaders'=>array_map(fn($id)=>$election['people'][$id],$leaders)];
        $election['round']++;$election['candidates']=$leaders;$election['votes']=[];
    }
    return $election;
}
function cast_election_vote(array $input,array $user): void
{
    if ($user['is_admin']) fail(403, 'Der technische Admin-Zugang nimmt nicht an der Wahl teil.');
    $election=election_check_round($input);$id=$user['id'];$target=$input['candidateId']??null;
    if (!in_array($id,election_voters($election),true)) fail(403, 'Du bist in dieser Wahlrunde nicht stimmberechtigt.');
    if (isset($election['votes'][$id])) fail(409, 'Deine Stimme für diese Runde wurde bereits abgegeben.');
    if (!is_string($target) || !in_array($target,$election['candidates'],true) || $target===$id) fail(422, 'Wähle eine andere Person aus den aktuellen Kandidaten.');
    $election['votes'][$id]=$target;
    if (count($election['votes'])===count(election_voters($election))) $election=close_election_round($election);
    save_setting('moderator_election',encode($election));
}
