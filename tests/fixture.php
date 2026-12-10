<?php
// CLI-only inspection/mutation of freshly created test databases; no HTTP endpoint.
declare(strict_types=1);
$testStorage = realpath(getenv('VSTA_STORAGE') ?: '');
$runtime = realpath(dirname(__DIR__) . '/.runtime');
if (PHP_SAPI !== 'cli' || !$testStorage || !$runtime || (!str_starts_with($testStorage, $runtime . DIRECTORY_SEPARATOR . 'security-') && !str_starts_with($testStorage, $runtime . DIRECTORY_SEPARATOR . 'integration-'))) exit(1);
require dirname(__DIR__) . '/app/bootstrap.php';
$input = json_decode(stream_get_contents(STDIN), true, 16, JSON_THROW_ON_ERROR);
function fixture_recording(string $id): void {
    $user=query('SELECT name FROM users WHERE id=?',[$id])->fetch();
    $pcm=str_repeat(pack('v',1000),6000);
    $wav='RIFF'.pack('V',36+strlen($pcm)).'WAVEfmt '.pack('VvvVVvv',16,1,1,24000,48000,2,16).'data'.pack('V',strlen($pcm)).$pcm;
    query('INSERT INTO player_recordings (id,user_id,owner_name,duration_ms,version,enabled,data) VALUES (?,?,?,?,?,0,?)',[bin2hex(random_bytes(16)),$id,$user['name'],250,bin2hex(random_bytes(16)),$wav]);
}
switch ($input['action']) {
    case 'player-recording':
        fixture_recording($input['id']);echo '{}';break;
    case 'age-question-requests':
        query('UPDATE presentation_questions SET created_at=created_at-? WHERE asker_id=?',[$input['milliseconds']??31000,$input['userId']]);echo '{}';break;
    case 'age-question-rejections':
        query("UPDATE presentation_questions SET ended_at=ended_at-? WHERE asker_id=? AND status='rejected'",[$input['milliseconds']??61000,$input['userId']]);echo '{}';break;
    case 'legacy-sound-library':
        query('DROP TABLE question_sound_options');echo '{}';break;
    case 'question-duration':
        query('UPDATE presentation_questions SET duration_ms=? WHERE id=? AND ended_at IS NOT NULL',[$input['durationMs'],$input['id']]);echo '{}';break;
    case 'legacy-question-snapshot':
        $rows=ceremony_results();
        foreach($rows as &$row)unset($row['questions']['askedDurationMs']);
        unset($row);save_setting('ceremony_results',encode($rows));echo '{}';break;
    case 'remove-question-history':
        query('DELETE FROM presentation_questions WHERE id=?',[$input['id']]);echo '{}';break;
    case 'election-complete':
        // Explicit prerequisite for isolated legacy account/upload/timer tests.
        // Election and stage suites exercise real ballots instead.
        $people=query('SELECT u.id,u.name FROM users u LEFT JOIN test_talks t ON t.user_id=u.id WHERE u.is_admin=0 AND t.user_id IS NULL ORDER BY u.name')->fetchAll();
        if (!$people) throw new RuntimeException('Fixture needs a real guest');
        save_setting('moderator_election',encode(['id'=>bin2hex(random_bytes(16)),'status'=>'complete','round'=>1,'people'=>array_column($people,'name','id'),'candidates'=>array_column($people,'id'),'votes'=>new stdClass(),'winner'=>$people[0],'previousRound'=>null]));
        echo '{}';
        break;
    case 'election-clear':
        query("DELETE FROM settings WHERE setting_key='moderator_election'");echo '{}';
        break;
    case 'certificate-data':
        echo encode(certificate_data(query('SELECT * FROM users WHERE id=?',[$input['id']])->fetch()));
        break;
    case 'timer-age':
        query('UPDATE presentation_timers SET started_at_ms=started_at_ms-? WHERE live_id=1', [(int)$input['milliseconds']]);
        echo '{}';
        break;
    case 'timer-inspect':
        echo encode(['count'=>(int)query('SELECT COUNT(*) FROM presentation_timers')->fetchColumn()]);
        break;
    case 'legacy-timer':
        query('DROP TABLE presentation_timers');
        echo '{}';
        break;
    case 'legacy-presented':
        query('UPDATE users SET presented=1 WHERE id=?', [$input['id']]);
        echo '{}';
        break;
    case 'presentation-ready':
        $id = $input['id'];
        $upload = bin2hex(random_bytes(16));
        mkdir(presentation_path($upload), 0700, true);
        foreach ([1,2] as $page) file_put_contents(presentation_path($upload) . '/' . $page . '.jpg', "\xff\xd8\xff\xe0TEST-FOLIE-" . $page);
        query('DELETE FROM presentation_uploads WHERE user_id=?', [$id]);
        query("INSERT INTO presentation_uploads (id,user_id,format,status,bytes,pages,error,created_at) VALUES (?,?,'pdf','ready',100,2,'',?)", [$upload,$id,time()]);
        query("UPDATE presentation_profiles SET title='Testvortrag',description='Eine Testtheorie.',upload_id=? WHERE user_id=?", [$upload,$id]);
        echo encode(['uploadId'=>$upload,'presentation'=>presentation_public(presentation_profile($id))]);
        break;
    case 'php-baseline':
        require dirname(__DIR__) . '/scripts/php-security-baseline.php';
        echo encode(php_security_baseline($input['version'], $input['os'], $input['packages'], $input['binary']));
        break;
    case 'reset-inspect':
        echo encode(['event' => current_event(), 'users' => (int)query('SELECT COUNT(*) FROM users')->fetchColumn(), 'accounts' => query('SELECT user_id,credential_version FROM user_accounts ORDER BY user_id')->fetchAll(), 'attempts' => (int)query("SELECT COUNT(*) FROM attempts WHERE bucket <> '__lock'")->fetchColumn(), 'talks' => (int)query('SELECT COUNT(*) FROM test_talks')->fetchColumn(), 'ratings' => (int)query('SELECT COUNT(*) FROM ratings')->fetchColumn()]);
        break;
    case 'reset-failure':
        $db->exec("CREATE TRIGGER reset_failure BEFORE UPDATE ON pools BEGIN SELECT RAISE(ABORT, 'RESET-ROLLBACK-SECRET'); END");
        echo '{}';
        break;
    case 'ceremony-seed':
        $people=query('SELECT id,name FROM users WHERE is_admin=0 ORDER BY name')->fetchAll();
        $db->beginTransaction();
        query('DELETE FROM ratings');
        foreach($people as $person)query('UPDATE users SET words=?,presented=1 WHERE id=?',[encode(['Geheim-'.$person['name'].'-1','Geheim-'.$person['name'].'-2','Geheim-'.$person['name'].'-3']),$person['id']]);
        foreach($people as $i=>$reviewer){
            $target=$people[($i+1)%count($people)];
            $targetIndex=($i+1)%count($people);
            $score=[9,9,7,7,5,null][$targetIndex];
            $hitCount=[3,3,2,2,1,0][$i];
            $guesses=[];for($j=1;$j<=3;$j++)$guesses[]=$j<=$hitCount?'Geheim-'.$target['name'].'-'.$j:'Falsch';
            query('INSERT INTO ratings (reviewer_id,target_id,scores,guesses) VALUES (?,?,?,?)',[$reviewer['id'],$target['id'],$score===null?null:encode([$score,$score,$score]),encode($guesses)]);
        }
        $db->commit();echo encode($people);
        break;
    case 'ceremony-ranking':
        echo encode(ceremony_ranking($input['results'],$input['kind']));
        break;
    case 'ceremony-storage':
        echo encode(query("SELECT setting_key FROM settings WHERE setting_key IN ('ceremony','ceremony_results')")->fetchAll());
        break;
    case 'account-meta':
        $id = query('SELECT id FROM users WHERE name_key=?', [norm($input['name'])])->fetchColumn();
        if (isset($input['ageSeen'])) query('UPDATE user_accounts SET last_seen_at=? WHERE user_id=?', [time() - $input['ageSeen'], $id]);
        echo encode(query('SELECT * FROM user_accounts WHERE user_id=?', [$id])->fetch());
        break;
    case 'legacy-account-metadata':
        query('DROP TABLE user_accounts');
        echo '{}';
        break;
    case 'maximum-state':
        $count = $config['max_participants'];
        $term = str_repeat('🌈', 80);
        $prefix = str_repeat('🌈', 79);
        $words = encode([$term, $prefix . '2', $prefix . '3']);
        $bingo = encode(array_map(fn($i) => $prefix . dechex($i), range(0, 15)));
        $guesses = encode([$term, $term, $term]);
        $db->beginTransaction();
        query('DELETE FROM users WHERE is_admin=0');
        $ids = [];
        for ($i = 0; $i < $count; $i++) {
            $id = bin2hex(random_bytes(16)); $ids[] = $id;
            query('INSERT INTO users (id,name,name_key,password_hash,is_admin,words,bingo,marked,presented) VALUES (?,?,?,?,0,?,?,?,1)', [$id, 'Gast' . $i, 'gast' . $i, '!disabled-load-test', $words, $bingo, encode(range(0,15))]);
        }
        foreach ($ids as $reviewer) foreach ($ids as $target) if ($reviewer !== $target) query('INSERT INTO ratings (reviewer_id,target_id,scores,guesses) VALUES (?,?,?,?)', [$reviewer, $target, '[10,10,10]', $guesses]);
        query('UPDATE event SET revealed=1,registration_open=0,current_id=NULL WHERE id=1');
        $db->commit();
        $_SESSION = ['csrf' => 'test', 'uid' => $ids[0]];
        fixture_recording($ids[0]);
        $started = hrtime(true);
        $state = public_state();
        $bytes = strlen(encode($state));
        echo encode(['participants' => count($state['participants']), 'results' => count($state['results']), 'votes' => $state['results'][0]['votes'], 'responseBytes' => $bytes, 'durationMs' => (hrtime(true) - $started) / 1e6, 'peakMemoryBytes' => memory_get_peak_usage(true)]);
        break;
    case 'set-budget':
        query('DELETE FROM attempts WHERE bucket=?', [rate_bucket($input['scope'], $input['identifier'])]);
        query('INSERT INTO attempts (bucket,hits,since_time) VALUES (?,?,?)', [rate_bucket($input['scope'], $input['identifier']), $input['hits'], time()]);
        echo '{}';
        break;
    case 'snapshot-race':
        // A second real SQLite connection commits a reset between the reader's queries.
        query('UPDATE event SET revealed=1 WHERE id=1');
        $before = current_event();
        $_SESSION = ['csrf' => 'test', 'uid' => query('SELECT id FROM users WHERE is_admin=1')->fetchColumn()];
        $result = consistent_read(function () use ($config) {
            $event = current_event(); // Establish the reader's snapshot.
            $writer = new PDO($config['dsn']);
            $writer->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            $writer->beginTransaction();
            $writer->exec('UPDATE event SET revealed=0,generation=generation+1 WHERE id=1');
            $writer->exec("UPDATE users SET words='[\"NEXT-EVENT-SECRET\",\"NEW2\",\"NEW3\"]' WHERE is_admin=0");
            $writer->commit();
            return build_public_state();
        });
        echo encode(['before' => $before, 'snapshot' => $result, 'after' => public_state()]);
        break;
    case 'test-evening-counts':
        echo encode(['users' => (int)query('SELECT COUNT(*) FROM users')->fetchColumn(), 'talks' => (int)query('SELECT COUNT(*) FROM test_talks')->fetchColumn(), 'ratings' => (int)query('SELECT COUNT(*) FROM ratings')->fetchColumn()]);
        break;
    case 'pin-info':
        $hash = registration_pin_hash();
        echo encode(['hash' => $hash, 'info' => password_get_info($hash), 'matches' => password_verify($input['pin'], $hash)]);
        break;
    case 'legacy-pinless-install':
        query('DROP TABLE settings');
        echo '{}';
        break;
    case 'hash-info':
        $hash = query('SELECT password_hash FROM users WHERE name_key=?', [norm($input['name'])])->fetchColumn();
        echo encode(['hash' => $hash, 'info' => password_get_info($hash), 'matches' => password_verify($input['password'], $hash)]);
        break;
    case 'set-legacy-hash':
        $hash = password_hash($input['password'], PASSWORD_BCRYPT, ['cost' => 10]);
        query('UPDATE users SET password_hash=? WHERE name_key=?', [$hash, norm($input['name'])]);
        echo '{}';
        break;
    case 'expire-limits':
        query('UPDATE attempts SET since_time=0 WHERE bucket <> ?', ['__lock']);
        echo '{}';
        break;
    case 'session-info':
        session_save_path($testStorage . '/sessions');
        session_id($input['sid']);
        session_start();
        echo encode($_SESSION);
        session_write_close();
        break;
    case 'age-session':
        session_save_path($testStorage . '/sessions');
        session_id($input['sid']);
        session_start();
        $_SESSION[$input['field']] = time() - $input['seconds'];
        session_write_close();
        echo '{}';
        break;
    default:
        exit(1);
}
