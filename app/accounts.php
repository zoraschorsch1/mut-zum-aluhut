<?php
declare(strict_types=1);

function account_by_id(string $id): ?array
{
    return query('SELECT u.*,a.registered_at,a.last_login_at,a.last_seen_at,a.last_action_at,a.login_count,a.credential_version,a.must_change_password,a.password_reset_at,a.password_changed_at FROM users u LEFT JOIN user_accounts a ON a.user_id=u.id WHERE u.id=?', [$id])->fetch() ?: null;
}

function create_account_metadata(string $id, bool $signedIn): void
{
    $now = time();
    query('INSERT INTO user_accounts (user_id,registered_at,last_login_at,last_seen_at,last_action_at,login_count) VALUES (?,?,?,?,?,?)', [$id, $now, $signedIn ? $now : null, $signedIn ? $now : null, $signedIn ? $now : null, $signedIn ? 1 : 0]);
}

function record_presence(bool $action = false): void
{
    $user = current_user();
    if (!$user) return;
    $now = time();
    if ($action) query('UPDATE user_accounts SET last_seen_at=?,last_action_at=? WHERE user_id=? AND credential_version=?', [$now, $now, $user['id'], $user['credential_version']]);
    else query('UPDATE user_accounts SET last_seen_at=? WHERE user_id=? AND credential_version=? AND (last_seen_at IS NULL OR last_seen_at<=?)', [$now, $user['id'], $user['credential_version'], $now - 30]);
}

/** Caller holds the event write lock and has reauthenticated the acting admin. */
function change_admin_role(array $input): void
{
    global $config;
    $id=$input['targetId']??null;$admin=$input['admin']??null;$expected=$input['expectedAdmin']??null;
    if (!is_string($id) || !is_bool($admin) || !is_bool($expected)) fail(422,'Ungültige Rollenänderung.');
    $target=account_by_id($id);
    if (!$target || query('SELECT 1 FROM test_talks WHERE user_id=?',[$id])->fetchColumn()) fail(404,'Wähle einen echten Benutzerzugang.');
    if ((bool)$target['is_admin']!==$expected || $admin===$expected) fail(409,'Die Rolle wurde inzwischen geändert. Bitte aktualisiere die Benutzerakte.');
    if (election_active()) fail(409,'Während einer laufenden Moderatorwahl bleiben die Rollen fest.');
    if (current_event()['current_id']===$id) fail(409,'Bitte pausiere zuerst den Vortrag dieser Person.');
    if (query("SELECT 1 FROM presentation_questions WHERE (asker_id=? OR presenter_id=?) AND status IN ('pending','active')",[$id,$id])->fetchColumn()) fail(409,'Bitte schließe zuerst die offenen Fragen dieser Person.');
    if ($admin && $target['must_change_password']) fail(409,'Die Person muss zuerst ihr vorläufiges Kennwort ändern.');
    if (!$admin && (int)query('SELECT COUNT(*) FROM users WHERE is_admin=1')->fetchColumn()<=1) fail(409,'Mindestens ein Admin-Zugang muss erhalten bleiben.');
    if (!$admin && (int)query('SELECT COUNT(*) FROM users WHERE is_admin=0')->fetchColumn()>=$config['max_participants']) fail(409,'Die maximale Teilnehmerzahl ist erreicht.');
    // Preserve the previous participant profile; an original setup admin returns as spectator.
    if (!$admin && count(json_decode($target['bingo'],true))!==16) query('UPDATE users SET bingo=?,marked=? WHERE id=?',[encode(sample(pool('bingo'),16)),'[]',$id]);
    query('UPDATE users SET is_admin=? WHERE id=?',[$admin?1:0,$id]);
    // Never let guest session lifetimes or an old admin session survive a role change.
    query('UPDATE user_accounts SET credential_version=credential_version+1 WHERE user_id=?',[$id]);
}

/** Admin-only activity/counts; never expose other users' passwords, words or guesses. */
function admin_user_statistics(): array
{
    $questionStats=question_statistics();
    $excluded = query('SELECT user_id FROM election_options WHERE excluded=1')->fetchAll(PDO::FETCH_COLUMN);
    $given = []; $received = []; $tips = [];
    foreach (query('SELECT reviewer_id,target_id,scores,guesses FROM ratings') as $rating) {
        if ($rating['scores'] !== null) {
            $given[$rating['reviewer_id']] = ($given[$rating['reviewer_id']] ?? 0) + 1;
            $received[$rating['target_id']] = ($received[$rating['target_id']] ?? 0) + 1;
        }
        $filled = count(array_filter(json_decode($rating['guesses'], true), fn($word) => trim($word) !== ''));
        $tips[$rating['reviewer_id']] = ($tips[$rating['reviewer_id']] ?? 0) + $filled;
    }
    $rows = query('SELECT u.id,u.name,u.is_admin,u.presented,u.marked,a.registered_at,a.last_login_at,a.last_seen_at,a.last_action_at,a.login_count,a.must_change_password,a.password_reset_at,a.password_changed_at,t.user_id AS demo_id FROM users u LEFT JOIN user_accounts a ON a.user_id=u.id LEFT JOIN test_talks t ON t.user_id=u.id ORDER BY u.is_admin DESC,u.name')->fetchAll();
    $presented = count(array_filter($rows, fn($row) => !$row['is_admin'] && $row['presented']));
    return array_map(function ($row) use ($given, $received, $tips, $presented, $excluded, $questionStats) {
        $id = $row['id'];
        $marked = json_decode($row['marked'], true);
        $out = ['id' => $id, 'name' => $row['name'], 'admin' => (bool)$row['is_admin'], 'demo' => $row['demo_id'] !== null,
            'moderatorEligible' => !$row['is_admin'] && $row['demo_id']===null && !in_array($id,$excluded,true),
            'presented' => (bool)$row['presented'], 'recentlyActive' => $row['last_seen_at'] !== null && (int)$row['last_seen_at'] >= time() - 120,
            'questions'=>$questionStats[$id]??[], 'loginCount' => (int)$row['login_count'], 'passwordChangeRequired' => (bool)$row['must_change_password'],
            'ratingsGiven' => $given[$id] ?? 0, 'ratingsReceived' => $received[$id] ?? 0, 'guessFieldsFilled' => $tips[$id] ?? 0,
            'ratingsAvailable' => $row['is_admin'] ? 0 : max(0, $presented - (int)$row['presented']),
            'bingoMarked' => count($marked), 'bingoLines' => bingo_lines($marked)];
        foreach (['registered_at' => 'registeredAt', 'last_login_at' => 'lastLoginAt', 'last_seen_at' => 'lastSeenAt', 'last_action_at' => 'lastActionAt', 'password_reset_at' => 'passwordResetAt', 'password_changed_at' => 'passwordChangedAt'] as $column => $field) $out[$field] = $row[$column] === null ? null : (int)$row[$column];
        return $out;
    }, $rows);
}
