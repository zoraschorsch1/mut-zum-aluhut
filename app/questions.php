<?php
declare(strict_types=1);

function question_rules(): array
{
    $rules=['limit'=>3,'requestCooldownSeconds'=>30,'rejectionCooldownSeconds'=>60];
    foreach (query("SELECT setting_key,setting_value FROM settings WHERE setting_key IN ('question_limit','question_request_seconds','question_rejection_seconds')") as $row) {
        $key=['question_limit'=>'limit','question_request_seconds'=>'requestCooldownSeconds','question_rejection_seconds'=>'rejectionCooldownSeconds'][$row['setting_key']];
        $rules[$key]=(int)$row['setting_value'];
    }
    return $rules;
}

/** One presentation per presenter; pausing/restarting it must not replenish questions. */
function question_allowance(string $userId, string $presenterId): array
{
    $limit=question_rules()['limit'];
    $used=(int)query('SELECT COUNT(*) FROM presentation_questions WHERE asker_id=? AND presenter_id=? AND accepted_at IS NOT NULL',[$userId,$presenterId])->fetchColumn();
    return ['limit'=>$limit,'used'=>$used,'remaining'=>max(0,$limit-$used)];
}

function question_request_limits(string $userId): array
{
    $times=query("SELECT MAX(created_at) AS requested,MAX(CASE WHEN status='rejected' THEN ended_at ELSE NULL END) AS rejected FROM presentation_questions WHERE asker_id=?",[$userId])->fetch();
    $rules=question_rules();
    $requested=$times['requested']===null?0:(int)$times['requested']+$rules['requestCooldownSeconds']*1000;
    $rejected=$times['rejected']===null?0:(int)$times['rejected'];
    $rejectedUntil=$rejected?$rejected+$rules['rejectionCooldownSeconds']*1000:0;
    return ['availableAtMs'=>max($requested,$rejectedUntil),'rejectedAtMs'=>$rejected,'rejectedUntilMs'=>$rejectedUntil];
}

function questions_open(): bool
{
    return query("SELECT setting_value FROM settings WHERE setting_key='questions_open'")->fetchColumn()==='1';
}

function active_question(): ?array
{
    return query("SELECT * FROM presentation_questions WHERE status='active' LIMIT 1")->fetch() ?: null;
}

/** All mutations share the event write lock. Client timestamps/counters are never trusted. */
function finish_question(array $q, string $result, bool $resume = true): void
{
    $now = presentation_now_ms();
    query('UPDATE presentation_questions SET status=?,ended_at=?,duration_ms=? WHERE id=?', [$result,$now,max(0,$now-(int)$q['accepted_at']),$q['id']]);
    query('DELETE FROM question_strokes WHERE question_id=?',[$q['id']]);
    if ($resume && $q['resume_timer'] && query('SELECT 1 FROM presentation_live WHERE run_id=?',[$q['run_id']])->fetchColumn()) {
        query('UPDATE presentation_timers SET started_at_ms=?,revision=revision+1 WHERE live_id=1',[$now]);
    }
}

/** End a run, reset, reveal or remove a participant without leaving a stuck timer. */
function cancel_questions(?string $userId = null, bool $resume = false): void
{
    $q=active_question();
    if ($q && ($userId===null || $q['asker_id']===$userId || $q['presenter_id']===$userId)) finish_question($q,'aborted',$resume);
    $where=$userId===null?'':' AND (asker_id=? OR presenter_id=?)';
    query("UPDATE presentation_questions SET status='cancelled',ended_at=? WHERE status='pending'".$where, $userId===null?[presentation_now_ms()]:[presentation_now_ms(),$userId,$userId]);
}

function question_action(string $action, array $input, array $user): void
{
    if (!questions_open()) fail(409,'Der Admin hat Zwischenfragen und Zeichnen gesperrt.');
    $live=presentation_live();
    if (!$live || ($input['runId']??null)!==$live['runId']) fail(409,'Dieser Vortrag läuft nicht mehr.');
    $now=presentation_now_ms();
    if ($action==='question-request') {
        if ($user['is_admin'] || $live['userId']===$user['id']) fail(403,'Nur Zuschauer können eine Zwischenfrage anmelden.');
        if (query("SELECT 1 FROM presentation_questions WHERE asker_id=? AND status IN ('pending','active')",[$user['id']])->fetchColumn()) fail(409,'Du hast bereits eine offene Frage.');
        if (question_allowance($user['id'],$live['userId'])['remaining']===0) fail(409,'Dein Fragenkontingent für diesen Vortrag ist aufgebraucht.');
        if ((int)query('SELECT COUNT(*) FROM presentation_questions')->fetchColumn()>=5000) fail(409,'Das Fragenlimit für diesen Abend ist erreicht.');
        if ((int)query('SELECT COUNT(*) FROM presentation_questions WHERE asker_id=?',[$user['id']])->fetchColumn()>=200) fail(409,'Dein Fragenlimit für diesen Abend ist erreicht.');
        $wait=question_request_limits($user['id'])['availableAtMs']-$now;
        if ($wait>0) {
            $seconds=(int)ceil($wait/1000);
            header('Retry-After: '.$seconds);
            fail(429,'Neue Frage in '.$seconds.' Sekunden möglich.');
        }
        query("INSERT INTO presentation_questions (id,run_id,asker_id,presenter_id,status,created_at) VALUES (?,?,?,?,'pending',?)",[bin2hex(random_bytes(16)),$live['runId'],$user['id'],$live['userId'],$now]);
        record_question_sound($live['runId'],$now);
        return;
    }
    $id=$input['questionId']??null;
    if (!is_string($id)) fail(422,'Eine Frage wird erwartet.');
    $q=query('SELECT * FROM presentation_questions WHERE id=? AND run_id=?',[$id,$live['runId']])->fetch();
    if (!$q) fail(409,'Diese Frage ist nicht mehr verfügbar.');
    if ($action==='question-cancel') {
        if ($q['asker_id']!==$user['id']) fail(403,'Du kannst nur deine eigene Anfrage zurückziehen.');
        if ($q['status']!=='pending') fail(409,'Eine angenommene Frage wird mit einer Antwortbewertung abgeschlossen.');
        query("UPDATE presentation_questions SET status='cancelled',ended_at=? WHERE id=?",[$now,$id]);
    } elseif ($action==='question-reject') {
        if (!$user['is_admin'] && $live['userId']!==$user['id']) fail(403,'Nur der Vortragende oder ein Admin darf Fragen ablehnen.');
        if ($q['status']!=='pending') fail(409,'Nur eine wartende Anfrage kann abgelehnt werden.');
        query("UPDATE presentation_questions SET status='rejected',ended_at=? WHERE id=?",[$now,$id]);
    } elseif ($action==='question-accept') {
        if (!$user['is_admin'] && $live['userId']!==$user['id']) fail(403,'Nur der Vortragende oder ein Admin darf Fragen annehmen.');
        if ($q['status']!=='pending' || active_question()) fail(409,'Es kann immer nur eine Frage aktiv sein.');
        if (question_allowance($q['asker_id'],$live['userId'])['remaining']===0) fail(409,'Das Fragenkontingent dieser Person ist aufgebraucht.');
        $timer=$live['timer'];$running=$timer['startedAtMs']!==null;
        $remaining=$timer['remainingMs']-($running?$now-$timer['startedAtMs']:0);
        query('UPDATE presentation_timers SET remaining_ms=?,started_at_ms=NULL,revision=revision+1 WHERE live_id=1',[$remaining]);
        query("UPDATE presentation_questions SET status='active',accepted_at=?,resume_timer=? WHERE id=?",[$now,$running?1:0,$id]);
    } elseif ($action==='question-finish' || $action==='question-abort') {
        if ($action==='question-abort') {
            if (!$user['is_admin']) fail(403,'Nur der Admin darf eine aktive Frage abbrechen.');
            $result='aborted';
        } else {
            if ($q['asker_id']!==$user['id']) fail(403,'Nur der Fragende darf die Antwort bewerten.');
            $result=$input['result']??null;
            if (!in_array($result,['satisfied','unsatisfied'],true)) fail(422,'Bitte bewerte die Antwort.');
        }
        if ($q['status']!=='active') fail(409,'Diese Frage ist nicht mehr aktiv.');
        finish_question($q,$result);
    } elseif ($action==='question-draw') {
        if ($q['status']!=='active' || $q['asker_id']!==$user['id']) fail(403,'Nur der aktuell Fragende darf zeichnen.');
        // Viewport orientation cannot be attested by a web server. This flag is a UI contract,
        // not an authorization boundary; identity, run, active question and page are checked here.
        if (($input['view']??null)!=='landscape') fail(422,'Zeichnen ist nur in der Querformatansicht vorgesehen.');
        if (($input['slide']??null)!==$live['slide'] || ($input['revision']??null)!==$live['revision']) fail(409,'Die Folie wurde inzwischen gewechselt.');
        $stroke=$input['strokeId']??null;$points=$input['points']??null;$color=$input['color']??null;
        if (!in_array($color,['black','red','green','white','yellow','blue'],true)) fail(422,'Wähle eine der sechs Zeichenfarben.');
        if (!is_string($stroke) || !preg_match('/\A[a-f0-9]{32}\z/',$stroke) || !is_array($points) || !array_is_list($points) || count($points)<2 || count($points)>256) fail(422,'Ungültiger Zeichenstrich.');
        foreach($points as $point) {
            if (!is_array($point) || !array_is_list($point) || count($point)!==2) fail(422,'Ungültiger Zeichenpunkt.');
            foreach($point as $v) if (!is_int($v) || $v<0 || $v>1000) fail(422,'Zeichenpunkte liegen außerhalb der Folie.');
        }
        $old=query('SELECT points,page,color FROM question_strokes WHERE question_id=? AND id=?',[$id,$stroke])->fetch();
        if ($old) {
            if ((int)$old['page']!==$live['slide'] || $old['points']!==encode($points) || $old['color']!==$color) fail(409,'Dieser Zeichenstrich wurde schon gespeichert.');
            return;
        }
        if ((int)query('SELECT COUNT(*) FROM question_strokes WHERE question_id=?',[$id])->fetchColumn()>=240) fail(409,'Für diese Frage sind maximal 240 Zeichenstriche möglich.');
        query('INSERT INTO question_strokes (id,question_id,page,points,color) VALUES (?,?,?,?,?)',[$stroke,$id,$live['slide'],encode($points),$color]);
    }
}

function public_questions(string $runId, int $page): array
{
    $out=['enabled'=>questions_open(),'active'=>null,'queue'=>[],'strokes'=>[]];
    $viewer=current_user();
    $limits=$viewer && !$viewer['is_admin'] ? question_request_limits($viewer['id']) : ['availableAtMs'=>0,'rejectedAtMs'=>0,'rejectedUntilMs'=>0];
    $out['requestAvailableAtMs']=$limits['availableAtMs'];
    $out['requestRejectedAtMs']=$limits['rejectedAtMs'];
    $out['requestRejectedUntilMs']=$limits['rejectedUntilMs'];
    $presenterId=query('SELECT user_id FROM presentation_live WHERE run_id=?',[$runId])->fetchColumn();
    $out['allowance']=$viewer && !$viewer['is_admin'] && $presenterId ? question_allowance($viewer['id'],$presenterId) : null;
    foreach(query("SELECT q.*,u.name FROM presentation_questions q JOIN users u ON u.id=q.asker_id WHERE q.run_id=? AND q.status IN ('pending','active') ORDER BY q.created_at,q.id",[$runId]) as $q) {
        $item=['id'=>$q['id'],'askerId'=>$q['asker_id'],'name'=>$q['name'],'startedAtMs'=>$q['accepted_at']===null?null:(int)$q['accepted_at'],'allowance'=>question_allowance($q['asker_id'],$q['presenter_id'])];
        if ($q['status']==='active') $out['active']=$item; else $out['queue'][]=$item;
    }
    if ($out['active']) foreach(query('SELECT id,points,color FROM question_strokes WHERE question_id=? AND page=? ORDER BY rowid',[$out['active']['id'],$page]) as $s) $out['strokes'][]=['id'=>$s['id'],'points'=>json_decode($s['points'],true),'color'=>$s['color']];
    return $out;
}

function question_statistics(): array
{
    $out=[];
    $empty=['asked'=>0,'askedDurationMs'=>0,'received'=>0,'answered'=>0,'satisfied'=>0,'unsatisfied'=>0,'aborted'=>0,'durationMs'=>0,'maxDurationMs'=>0,'sessions'=>0];
    foreach(query('SELECT asker_id,presenter_id,status,duration_ms FROM presentation_questions WHERE accepted_at IS NOT NULL') as $q) {
        $a=$q['asker_id'];$p=$q['presenter_id'];$out[$a]??=$empty;$out[$p]??=$empty;
        $out[$a]['asked']++;
        $out[$p]['received']++;
        if (in_array($q['status'],['satisfied','unsatisfied'],true)) { $out[$p]['answered']++;$out[$p][$q['status']]++; }
        if ($q['status']==='aborted') $out[$p]['aborted']++;
        if ($q['duration_ms']!==null) {
            $out[$a]['askedDurationMs']+=(int)$q['duration_ms'];
            $out[$p]['sessions']++;$out[$p]['durationMs']+=(int)$q['duration_ms'];
            $out[$p]['maxDurationMs']=max($out[$p]['maxDurationMs'],(int)$q['duration_ms']);
        }
    }
    return $out;
}

function question_history(): array
{
    return array_map(fn($q)=>['asker'=>$q['asker'],'presenter'=>$q['presenter'],'result'=>$q['status'],'durationMs'=>(int)$q['duration_ms']],query("SELECT a.name AS asker,p.name AS presenter,q.status,q.duration_ms FROM presentation_questions q JOIN users a ON a.id=q.asker_id JOIN users p ON p.id=q.presenter_id WHERE q.ended_at IS NOT NULL AND q.accepted_at IS NOT NULL ORDER BY q.ended_at DESC LIMIT 100")->fetchAll());
}
