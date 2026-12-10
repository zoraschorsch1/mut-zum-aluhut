<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

try {
    require dirname(__DIR__) . '/app/http.php';
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 100000) {
        http_response_code(413);
        echo '{"error":"Die Eingabe ist zu groß."}';
        exit;
    }
    require dirname(__DIR__) . '/app/bootstrap.php';
    $action = $_GET['action'] ?? 'state';
    if (!is_string($action)) fail(422, 'Ungültige Funktion.');
    $method = $_SERVER['REQUEST_METHOD'];
    if ($method === 'GET') {
        if ($action === 'recording') serve_player_recording();
        if ($action === 'sound') serve_question_sound();
        if ($action === 'state') {
            if (!current_user()) limit_requests([[rate_bucket('public-state', $_SERVER['REMOTE_ADDR'] ?? ''), 600, 60]]);
            record_presence();
            echo encode(public_state(($_GET['view'] ?? '') === 'stage'));
            exit;
        }
        if ($action === 'name') {
            limit_requests([[rate_bucket('name-check', $_SERVER['REMOTE_ADDR'] ?? ''), 120, 60]]);
            if (!is_string($_GET['name'] ?? null) || !mb_check_encoding($_GET['name'], 'UTF-8')) fail(422, 'Ungültiger Name.');
            $name = trim($_GET['name']);
            if (mb_strlen($name) < 2 || mb_strlen($name) > 40) fail(422, 'Dein Name braucht 2 bis 40 Zeichen.');
            $exists = (bool)query('SELECT id FROM users WHERE name_key=?', [norm($name)])->fetchColumn();
            echo encode(['exists' => $exists, 'registrationOpen' => (bool)current_event()['registration_open'] && registration_pin_hash() !== '']);
            exit;
        }
        fail(404, 'Unbekannte Funktion.');
    }
    if ($method !== 'POST') fail(405, 'Diese Anfrage ist nicht erlaubt.');
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') fail(403, 'Seitenübergreifende Anfragen sind nicht erlaubt.');
    if (!local_development() && $config['public_origin'] && isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN'] !== rtrim($config['public_origin'], '/')) fail(403, 'Diese Herkunft ist nicht erlaubt.');
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') fail(415, 'JSON wird erwartet.');
    if (!hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) fail(403, 'Die Sitzung ist veraltet. Bitte lade die Seite neu.');
    $raw = file_get_contents('php://input', false, null, 0, 100001);
    if (strlen($raw) > 100000) fail(413, 'Die Eingabe ist zu groß.');
    $input = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($input) || !str_starts_with(ltrim($raw), '{')) fail(422, 'Ein JSON-Objekt wird erwartet.');
    $text = function (string $key, int $max = 200) use ($input): string {
        if (!isset($input[$key]) || !is_string($input[$key]) || mb_strlen($input[$key]) > $max) fail(422, 'Ungültige Eingabe: ' . $key);
        return trim($input[$key]);
    };
    $preparedUser = null;
    $preparedHash = null;
    $preparedPinHash = null;
    $pinReservations = [];
    $signedIn = current_user();
    if (!empty($signedIn['must_change_password']) && !in_array($action, ['change-password', 'logout'], true)) fail(403, 'Bitte ändere zuerst dein vorläufiges Kennwort.');
    $preparedTarget = null;
    $preparedAdmin = null;
    if (in_array($action, ['login', 'register', 'setup'], true)) {
        $name = $text('name', 40);
        limit_requests(auth_limits($action, $name));
        $password = $input['password'] ?? null;
        if ($action === 'login') {
            $preparedUser = query('SELECT * FROM users WHERE name_key=?', [norm($name)])->fetch() ?: null;
            if ($preparedUser && query('SELECT user_id FROM test_talks WHERE user_id=?', [$preparedUser['id']])->fetchColumn()) fail(401, 'Name oder Kennwort stimmt nicht.');
            if (!valid_login_password($password, $preparedUser['password_hash'] ?? null)) fail(401, 'Name oder Kennwort stimmt nicht.');
            if (password_needs_rehash($preparedUser['password_hash'], PASSWORD_ARGON2ID, PASSWORD_OPTIONS)) $preparedHash = make_password_hash($password);
        } else {
            $error = new_password_error($password, $name);
            if ($error) fail(422, $error);
            if ($action === 'register') {
                $preparedPinHash = registration_pin_hash();
                if (!current_event()['registration_open'] || current_event()['revealed'] || $preparedPinHash === '') fail(403, 'Die Registrierung ist gerade geschlossen.');
                // Reserve before verifying, independently of the chosen name and browser session.
                $pinReservations = limit_requests([
                    [rate_bucket('registration-pin-ip', $_SERVER['REMOTE_ADDR'] ?? 'unknown'), 10, 900],
                    [rate_bucket('registration-pin', 'global'), 40, 900],
                ]);
                $pin = $input['registrationPin'] ?? null;
                if (!is_string($pin) || !preg_match('/\A[0-9]{4}\z/', $pin) || !verify_secret($pin, $preparedPinHash)) fail(403, 'Der Registrierungscode fehlt oder ist falsch. Bitte frage den Admin nach dem vierstelligen Code.');
                refund_requests($pinReservations);
            }
            if ($action === 'setup') {
                if (query('SELECT COUNT(*) FROM users WHERE is_admin=1')->fetchColumn()) fail(409, 'Der Admin ist bereits eingerichtet.');
                $token = $input['setupToken'] ?? null;
                if (!local_setup_allowed() && !valid_setup_token($token)) fail(403, 'Der Einrichtungsschlüssel fehlt oder ist falsch.');
            }
            $preparedHash = make_password_hash($password);
        }
    } elseif ($action === 'admin-role') {
        $preparedAdmin = require_user(true);
        limit_requests(auth_limits($action, $preparedAdmin['name']));
        if (!valid_login_password($input['adminPassword'] ?? null, $preparedAdmin['password_hash'])) fail(403, 'Das Admin-Kennwort stimmt nicht.');
    } elseif ($action === 'reset-user-password') {
        $preparedAdmin = require_user(true);
        limit_requests(auth_limits($action, $preparedAdmin['name']));
        if (!valid_login_password($input['adminPassword'] ?? null, $preparedAdmin['password_hash'])) fail(403, 'Das Admin-Kennwort stimmt nicht.');
        $preparedTarget = account_by_id($text('targetId', 32));
        if (!$preparedTarget || $preparedTarget['is_admin'] || query('SELECT user_id FROM test_talks WHERE user_id=?', [$preparedTarget['id']])->fetchColumn()) fail(403, 'Kennwörter können nur für echte Gastkonten zurückgesetzt werden.');
        $error = new_password_error($input['temporaryPassword'] ?? null, $preparedTarget['name']);
        if ($error) fail(422, $error);
        if (($input['temporaryPassword'] ?? null) !== ($input['repeatPassword'] ?? null)) fail(422, 'Die Kennwörter stimmen nicht überein.');
        $preparedHash = make_password_hash($input['temporaryPassword']);
    } elseif ($action === 'change-password') {
        $preparedUser = require_user(false, true);
        limit_requests(auth_limits($action, $preparedUser['name']));
        if (empty($preparedUser['must_change_password'])) fail(409, 'Für diesen Zugang ist keine Kennwortänderung erforderlich.');
        if (!valid_login_password($input['currentPassword'] ?? null, $preparedUser['password_hash'])) fail(403, 'Das vorläufige Kennwort stimmt nicht.');
        $error = new_password_error($input['newPassword'] ?? null, $preparedUser['name']);
        if ($error) fail(422, $error);
        if (($input['newPassword'] ?? null) !== ($input['repeatPassword'] ?? null)) fail(422, 'Die Kennwörter stimmen nicht überein.');
        if ($input['newPassword'] === $input['currentPassword']) fail(422, 'Wähle ein anderes Kennwort als das vorläufige Kennwort.');
        $preparedHash = make_password_hash($input['newPassword']);
    } elseif (in_array($action, ['reset', 'factory-reset'], true)) {
        $preparedUser = require_user(true);
        limit_requests(auth_limits($action, $preparedUser['name']));
        $confirmation = $action === 'factory-reset' ? 'ALLES LÖSCHEN' : 'ZURÜCKSETZEN';
        if (mb_strtoupper($text('confirmation', 80), 'UTF-8') !== $confirmation) fail(422, 'Bitte gib ' . $confirmation . ' ein.');
        if (!valid_login_password($input['password'] ?? null, $preparedUser['password_hash'])) fail(403, 'Das Admin-Kennwort stimmt nicht.');
        if ($action === 'factory-reset' && !local_setup_allowed() && !valid_setup_token($input['setupToken'] ?? null)) fail(403, 'Bitte bestätige den Einrichtungsschlüssel. Er wird nach dem Reset für den neuen Admin-Zugang benötigt.');
    } elseif ($action === 'pizza-order') {
        $user=require_user(false,false,true,true);
        limit_requests([[rate_bucket('pizza-order',$user['id']),30,60]]);
    } elseif ($action === 'recording-phrase') {
        $user=require_user(false,false,true);
        limit_requests([[rate_bucket('phrase-choice',$user['id']),60,60]]);
    } elseif ($action !== 'logout') {
        $user = require_user(!in_array($action, ['rate', 'bingo', 'profile', 'slide', 'timer', 'election-vote', 'question-request', 'question-cancel', 'question-accept', 'question-reject', 'question-finish', 'question-abort', 'question-draw'], true));
        limit_requests([[rate_bucket('mutations', $user['id']), 180, 60]]);
        if ($action === 'registration-pin') {
            $pin = $input['registrationPin'] ?? null;
            if (!is_string($pin) || !preg_match('/\A[0-9]{4}\z/', $pin)) fail(422, 'Der Registrierungscode muss aus genau vier Ziffern bestehen.');
            $preparedPinHash = make_password_hash($pin);
        }
    }
    // Serialize state transitions, registration, deletion and reset on the event row.
    $db->beginTransaction();
    query('UPDATE event SET id=id WHERE id=1');
    $event = current_event();
    $auditActorId = current_user()['id'] ?? null;
    $electionUser = current_user();
    if ($electionUser && !in_array($action,['login','register','setup','logout','change-password','pizza-order'],true)) require_pizza($electionUser);
    if ($electionUser && !in_array($action,['login','register','setup','logout','change-password','recording-phrase','pizza-order'],true)) require_recording($electionUser);
    if ($electionUser && !in_array($action,['login','logout','change-password','election-vote','recording-phrase','pizza-order'],true)) require_election_clear($electionUser);

    switch ($action) {
        case 'pizza-settings':
            set_pizza_enabled($input);
            break;
        case 'pizza-order':
            save_pizza_order($input);
            break;
        case 'recording-phrase':
            choose_recording_phrase($input);
            break;
        case 'recording-phrases':
            save_recording_phrases($input);
            break;
        case 'recording-enabled':
        case 'recording-delete':
            modify_player_recording($action,$input);
            break;
        case 'admin-role':
            $actor=require_user(true);
            if (!hash_equals($actor['password_hash'],$preparedAdmin['password_hash'])) fail(401,'Bitte melde dich erneut an.');
            change_admin_role($input);
            break;
        case 'sound-enabled':
            require_user(true);
            $slot=sound_slot($input['slot']??null);
            if (!is_bool($input['enabled']??null) || !is_bool($input['expectedEnabled']??null) || !is_string($input['version']??null)) fail(422,'Ungültige Soundauswahl.');
            $sound=query('SELECT s.version,COALESCE(o.enabled,1) AS enabled FROM question_sounds s LEFT JOIN question_sound_options o ON o.slot=s.slot WHERE s.slot=?',[$slot])->fetch();
            if (!$sound || $sound['version']!==$input['version'] || (bool)$sound['enabled']!==$input['expectedEnabled']) fail(409,'Die Soundauswahl wurde inzwischen geändert. Bitte aktualisiere die Ansicht.');
            query('DELETE FROM question_sound_options WHERE slot=?',[$slot]);
            query('INSERT INTO question_sound_options (slot,enabled) VALUES (?,?)',[$slot,$input['enabled']?1:0]);
            break;
        case 'sound-delete':
            require_user(true);
            $slot=sound_slot($input['slot']??null);
            $version=$input['version']??null;
            if (!is_string($version) || $version==='' || query('SELECT version FROM question_sounds WHERE slot=?',[$slot])->fetchColumn()!==$version) fail(409,'Dieser Soundplatz wurde inzwischen geändert. Bitte aktualisiere die Ansicht.');
            query('DELETE FROM question_sounds WHERE slot=?',[$slot]);
            break;
        case 'bingo-settings':
            require_user(true);
            if (!is_bool($input['open']??null)) fail(422,'Ungültige Bingo-Einstellung.');
            save_setting('bingo_open',$input['open']?'1':'0');
            break;
        case 'question-settings':
            require_user(true);
            if (!is_bool($input['open']??null)) fail(422,'Ungültige Einstellung.');
            if (!$input['open']) cancel_questions(null,true);
            save_setting('questions_open',$input['open']?'1':'0');
            break;
        case 'question-rules':
            require_user(true);
            foreach (['limit'=>[1,100],'requestCooldownSeconds'=>[0,3600],'rejectionCooldownSeconds'=>[0,3600]] as $key=>[$min,$max]) {
                if (!is_int($input[$key]??null) || $input[$key]<$min || $input[$key]>$max) fail(422,'Fragenkontingent: 1–100; Sperrzeiten: 0–3600 ganze Sekunden.');
            }
            save_setting('question_limit',(string)$input['limit']);
            save_setting('question_request_seconds',(string)$input['requestCooldownSeconds']);
            save_setting('question_rejection_seconds',(string)$input['rejectionCooldownSeconds']);
            break;
        case 'question-request':
        case 'question-cancel':
        case 'question-accept':
        case 'question-reject':
        case 'question-finish':
        case 'question-abort':
        case 'question-draw':
            question_action($action,$input,require_user());
            break;
        case 'certificate-settings':
            require_user(true);
            $name=$input['president2Name']??null;
            if (!is_string($name) || !mb_check_encoding($name,'UTF-8') || mb_strlen(trim($name))<2 || mb_strlen($name)>80 || preg_match('/[\x00-\x1F\x7F]/u',$name)) fail(422, 'Der Name für das zweite Amt braucht 2 bis 80 Zeichen ohne Steuerzeichen.');
            save_setting('certificate_president2_name',trim($name));
            break;
        case 'election-eligibility':
            require_user(true);
            if (election_state()!==null) fail(409, 'Die Kandidatenliste ist seit Wahlstart fest.');
            $target=$text('targetId',32);
            if (!is_bool($input['eligible']??null)) fail(422,'Ungültige Einstellung.');
            if (!query('SELECT u.id FROM users u LEFT JOIN test_talks t ON t.user_id=u.id WHERE u.id=? AND u.is_admin=0 AND t.user_id IS NULL',[$target])->fetchColumn()) fail(404,'Dieser Gastzugang wurde nicht gefunden.');
            query('DELETE FROM election_options WHERE user_id=?',[$target]);
            query('INSERT INTO election_options (user_id,excluded) VALUES (?,?)',[$target,$input['eligible']?0:1]);
            break;
        case 'election-start':
            require_user(true);
            if (($input['confirmation']??null)!=='WAHL STARTEN') fail(422,'Bitte bestätige den Start der Moderatorwahl.');
            start_election();
            break;
        case 'election-vote':
            cast_election_vote($input,require_user());
            break;
        case 'election-close':
            require_user(true);
            if (($input['confirmation']??null)!=='RUNDE SCHLIESSEN') fail(422,'Bitte bestätige den vorzeitigen Rundenschluss.');
            save_setting('moderator_election',encode(close_election_round(election_check_round($input))));
            break;
        case 'profile':
            save_presentation_profile($input, require_user());
            break;
        case 'timer':
            update_presentation_timer($input, require_user());
            break;
        case 'presentation-access':
            require_user(true);
            if (!in_array($input['kind'] ?? null, ['profile','uploads'], true) || !is_bool($input['open'] ?? null)) fail(422, 'Bitte wähle die Freigabe und ihren Status.');
            $key = $input['kind'] === 'profile' ? 'presentation_profiles_open' : 'presentation_uploads_open';
            query('UPDATE settings SET setting_value=? WHERE setting_key=?', [$input['open'] ? '1' : '0', $key]);
            break;
        case 'slide':
            $user = require_user();
            $live = presentation_live();
            if (!$live || (!$user['is_admin'] && $live['userId'] !== $user['id'])) fail(403, 'Nur die vortragende Person oder der Admin kann die Folien wechseln.');
            if (($input['runId'] ?? null) !== $live['runId'] || ($input['revision'] ?? null) !== $live['revision']) fail(409, 'Die Folie hat sich inzwischen geändert. Bitte aktualisiere die Ansicht.');
            $slide = $input['slide'] ?? null;
            if (!is_int($slide) || $slide < 1 || $slide > $live['pages']) fail(422, 'Diese Folie existiert nicht.');
            query('UPDATE presentation_live SET slide=?,revision=revision+1 WHERE id=1', [$slide]);
            break;
        case 'reset-user-password':
            $admin = require_user(true);
            if (!hash_equals($admin['password_hash'], $preparedAdmin['password_hash'])) fail(401, 'Bitte melde dich erneut an.');
            $target = account_by_id($preparedTarget['id']);
            if (!$target || $target['is_admin'] || !hash_equals($target['password_hash'], $preparedTarget['password_hash']) || (int)$target['credential_version'] !== (int)$preparedTarget['credential_version']) fail(409, 'Der Zugang wurde inzwischen geändert. Bitte lade die Benutzerübersicht neu.');
            query('UPDATE users SET password_hash=? WHERE id=?', [$preparedHash, $target['id']]);
            query('UPDATE user_accounts SET credential_version=credential_version+1,must_change_password=1,password_reset_at=? WHERE user_id=?', [time(), $target['id']]);
            break;
        case 'change-password':
            $user = require_user(false, true);
            if (empty($user['must_change_password']) || !hash_equals($user['password_hash'], $preparedUser['password_hash']) || (int)$user['credential_version'] !== (int)$preparedUser['credential_version']) fail(409, 'Der Zugang wurde inzwischen geändert. Bitte melde dich erneut an.');
            query('UPDATE users SET password_hash=? WHERE id=?', [$preparedHash, $user['id']]);
            query('UPDATE user_accounts SET credential_version=credential_version+1,must_change_password=0,password_changed_at=?,last_action_at=? WHERE user_id=?', [time(), time(), $user['id']]);
            clear_authentication();
            break;
        case 'test-evening':
            require_user(true);
            if (($input['confirmation'] ?? '') !== 'TESTABEND') fail(422, 'Bitte bestätige den Start mit TESTABEND.');
            start_test_evening();
            break;
        case 'setup':
        case 'register':
            $name = $text('name', 40);
            if (mb_strlen($name) < 2 || preg_match('/[\x00-\x1f\x7f]/u', $name)) fail(422, 'Bitte verwende einen Namen mit 2 bis 40 Zeichen.');
            $password = $input['password'] ?? null;
            $admin = $action === 'setup';
            if ($admin) {
                if (query('SELECT COUNT(*) FROM users WHERE is_admin=1')->fetchColumn()) fail(409, 'Der Admin ist bereits eingerichtet.');
            } else {
                if (!$event['registration_open'] || $event['revealed']) fail(403, 'Die Registrierung ist gerade geschlossen.');
                if (!hash_equals(registration_pin_hash(), $preparedPinHash)) fail(409, 'Der Registrierungscode wurde gerade geändert. Bitte frage den Admin nach dem aktuellen Code.');
                if (!query('SELECT COUNT(*) FROM users WHERE is_admin=1')->fetchColumn()) fail(409, 'Der Admin muss die App zuerst einrichten.');
                if ((int)query('SELECT COUNT(*) FROM users WHERE is_admin=0')->fetchColumn() >= $config['max_participants']) fail(409, 'Die maximale Teilnehmerzahl ist erreicht. Bitte wende dich an den Admin.');
            }
            if (query('SELECT id FROM users WHERE name_key=?', [norm($name)])->fetchColumn()) fail(409, 'Diesen Namen gibt es schon. Bitte anmelden oder einen anderen Namen wählen.');
            $words = pool('words');
            $bingo = pool('bingo');
            if (!$admin && (count($words) < 3 || count($bingo) < 16)) fail(409, 'Der Admin muss zuerst die Begriffslisten vervollständigen.');
            $id = bin2hex(random_bytes(16));
            $isPresenter = !$admin && ($input['isPresenter'] ?? true);
            if (!$admin && array_key_exists('isPresenter', $input) && !is_bool($input['isPresenter'])) fail(422, 'Bitte wähle deine Teilnahmeart.');
            query('INSERT INTO users (id,name,name_key,password_hash,is_admin,words,bingo,marked) VALUES (?,?,?,?,?,?,?,?)', [$id, $name, norm($name), $preparedHash, $admin ? 1 : 0, encode($isPresenter ? sample($words, 3) : []), encode($admin ? [] : sample($bingo, 16)), '[]']);
            query('INSERT INTO presentation_profiles (user_id,is_presenter,title,description) VALUES (?,?,?,?)', [$id, $isPresenter ? 1 : 0, '', '']);
            create_account_metadata($id, true);
            authenticate_session($id, $admin);
            break;
        case 'login':
            $user = query('SELECT * FROM users WHERE id=?', [$preparedUser['id']])->fetch();
            if (!$user || !hash_equals($user['password_hash'], $preparedUser['password_hash'])) fail(401, 'Bitte melde dich erneut an.');
            if ($preparedHash) query('UPDATE users SET password_hash=? WHERE id=?', [$preparedHash, $user['id']]);
            query('UPDATE user_accounts SET last_login_at=?,last_seen_at=?,login_count=login_count+1 WHERE user_id=?', [time(), time(), $user['id']]);
            query('DELETE FROM attempts WHERE bucket=?', [rate_bucket('login-account', norm($name))]);
            authenticate_session($user['id'], (bool)$user['is_admin']);
            break;
        case 'logout':
            record_presence(true);
            clear_authentication();
            break;
        case 'rate':
            $user = require_user();
            if ($user['is_admin']) fail(403, 'Zum Mitspielen brauchst du einen Gastzugang.');
            if ($event['revealed']) fail(409, 'Der Abend ist abgeschlossen. Die Ergebnisse stehen fest.');
            $targetId = $text('targetId', 32);
            if ($targetId === $user['id']) fail(403, 'Den eigenen Vortrag kannst du nicht bewerten.');
            $target = query('SELECT * FROM users WHERE id=? AND is_admin=0', [$targetId])->fetch();
            if (!$target || !$target['presented']) fail(409, 'Dieser Vortrag ist noch nicht freigegeben.');
            $scores = $input['scores'] ?? null;
            if ($scores !== null && (!is_array($scores) || !array_is_list($scores) || count($scores) !== 3)) fail(422, 'Bitte bewerte alle drei Kategorien.');
            if ($scores !== null) foreach ($scores as $score) if (!is_int($score) || $score < 0 || $score > 10) fail(422, 'Erlaubt sind ganze Punkte von 0 bis 10.');
            $guesses = $input['guesses'] ?? null;
            if (!is_array($guesses) || !array_is_list($guesses) || count($guesses) !== 3) fail(422, 'Bitte verwende die drei Wortfelder.');
            foreach ($guesses as &$guess) {
                if (!is_string($guess) || mb_strlen($guess) > 80) fail(422, 'Ein Wort darf höchstens 80 Zeichen haben.');
                $guess = trim($guess);
            }
            unset($guess);
            query('DELETE FROM ratings WHERE reviewer_id=? AND target_id=?', [$user['id'], $targetId]);
            query('INSERT INTO ratings (reviewer_id,target_id,scores,guesses) VALUES (?,?,?,?)', [$user['id'], $targetId, $scores === null ? null : encode($scores), encode($guesses)]);
            break;
        case 'bingo':
            $user = require_user();
            if ($user['is_admin']) fail(403, 'Zum Mitspielen brauchst du einen Gastzugang.');
            if (!bingo_open()) fail(409, 'Bingo ist derzeit vom Admin gesperrt.');
            if ($event['revealed']) fail(409, 'Der Abend ist abgeschlossen.');
            $index = $input['index'] ?? null;
            if (!is_int($index) || $index < 0 || $index > 15 || !is_bool($input['marked'] ?? null)) fail(422, 'Ungültiges Bingo-Feld.');
            $marked = array_values(array_filter(json_decode($user['marked'], true), fn($v) => $v !== $index));
            if ($input['marked']) $marked[] = $index;
            sort($marked);
            query('UPDATE users SET marked=? WHERE id=?', [encode($marked), $user['id']]);
            break;
        case 'registration':
            require_user(true);
            if ($event['revealed']) fail(409, 'Nach der Auflösung ist die Registrierung geschlossen.');
            if (!is_bool($input['open'] ?? null)) fail(422, 'Ungültige Einstellung.');
            if ($input['open'] && registration_pin_hash() === '') fail(409, 'Lege zuerst einen vierstelligen Registrierungscode fest.');
            query('UPDATE event SET registration_open=? WHERE id=1', [$input['open'] ? 1 : 0]);
            break;
        case 'registration-pin':
            require_user(true);
            query("UPDATE settings SET setting_value=? WHERE setting_key='registration_pin_hash'", [$preparedPinHash]);
            break;
        case 'present':
            require_user(true);
            if ($event['revealed']) fail(409, 'Der Abend ist bereits abgeschlossen.');
            $targetId = $input['targetId'] ?? null;
            if ($targetId !== null && !is_string($targetId)) fail(422, 'Ungültiger Vortrag.');
            start_presentation($targetId);
            if ($targetId !== null) {
                if (!is_string($targetId) || !query('SELECT id FROM users WHERE id=? AND is_admin=0', [$targetId])->fetchColumn()) fail(404, 'Dieser Benutzer wurde nicht gefunden.');
                query('UPDATE users SET presented=1 WHERE id=?', [$targetId]);
            }
            query('UPDATE event SET current_id=? WHERE id=1', [$targetId]);
            break;
        case 'reveal':
            require_user(true);
            if (election_active()) fail(409,'Zuerst muss die Moderatorwahl entschieden sein.');
            if (($input['confirmation'] ?? '') !== 'AUFLÖSEN') fail(422, 'Bitte bestätige die Auflösung.');
            if ($event['revealed']) fail(409, 'Die Siegerehrung hat bereits begonnen.');
            cancel_questions();
            save_setting('ceremony_results', encode(calculate_results()));
            save_setting('ceremony', encode(['presentation' => 0, 'words' => 0, 'complete' => false, 'focus' => 'presentation', 'revision' => 1]));
            query('UPDATE event SET revealed=1,registration_open=0,current_id=NULL WHERE id=1');
            break;
        case 'ceremony-step':
        case 'ceremony-focus':
        case 'ceremony-finish':
            require_user(true);
            if (!$event['revealed'] || ($input['generation'] ?? null) !== (int)$event['generation']) fail(409, 'Der Abend hat sich geändert. Bitte lade die Ansicht neu.');
            $ceremony = ceremony_state();
            if ($ceremony['complete']) fail(409, 'Die Siegerehrung ist bereits abgeschlossen.');
            if ($action === 'ceremony-finish') {
                if ($ceremony['presentation'] !== 3 || $ceremony['words'] !== 3) fail(409, 'Enthülle zuerst beide Podeste vollständig.');
                $ceremony['complete'] = true;
            } else {
                $kind = $input['kind'] ?? null;
                if (!is_string($kind) || !in_array($kind, ['presentation', 'words'], true)) fail(422, 'Unbekanntes Ranking.');
                if ($action === 'ceremony-step') {
                    $expectedRank = 3 - $ceremony[$kind];
                    if ($expectedRank < 1 || ($input['rank'] ?? null) !== $expectedRank) fail(409, 'Dieser Schritt wurde bereits freigegeben oder ist noch nicht an der Reihe.');
                    $ceremony[$kind]++;
                }
                $ceremony['focus'] = $kind;
            }
            $ceremony['revision']++;
            save_setting('ceremony', encode($ceremony));
            break;
        case 'pools':
            require_user(true);
            $kind = $text('kind', 16);
            if (!in_array($kind, ['words', 'bingo'], true)) fail(422, 'Unbekannter Pool.');
            $rawTerms = $input['terms'] ?? null;
            if (!is_array($rawTerms) || count($rawTerms) > 1000) fail(422, 'Maximal 1.000 Begriffe pro Liste.');
            $terms = [];
            foreach ($rawTerms as $term) {
                if (!is_string($term) || mb_strlen($term) > 80) fail(422, 'Jeder Begriff darf höchstens 80 Zeichen haben.');
                if (trim($term) !== '') $terms[norm($term)] ??= trim($term);
            }
            $min = $kind === 'words' ? 3 : 16;
            if (count($terms) < $min) fail(422, 'Es werden mindestens ' . $min . ' unterschiedliche Begriffe benötigt.');
            query('UPDATE pools SET terms=? WHERE kind=?', [encode(array_values($terms)), $kind]);
            break;
        case 'delete-user':
            require_user(true);
            if (election_active()) fail(409,'Während der Moderatorwahl bleibt die Teilnehmerliste fest. Schließe die Wahl ab oder setze den Abend zurück.');
            if ($event['revealed'] && !ceremony_state()['complete']) fail(409, 'Während der Siegerehrung bleiben die Plätze fest. Schließe sie zuerst ab oder setze den Abend zurück.');
            $target = query('SELECT * FROM users WHERE id=? AND is_admin=0', [$text('targetId', 32)])->fetch();
            if (!$target) fail(404, 'Dieser Benutzer wurde nicht gefunden.');
            if (($input['confirmName'] ?? '') !== $target['name']) fail(422, 'Bitte bestätige den Namen des Benutzers.');
            cancel_questions($target['id'],true);
            query('UPDATE event SET current_id=NULL WHERE current_id=?', [$target['id']]);
            query('DELETE FROM users WHERE id=?', [$target['id']]);
            if ($event['revealed']) save_setting('ceremony_results', encode(calculate_results()));
            break;
        case 'reset':
        case 'factory-reset':
            $admin = require_user(true);
            if (!hash_equals($admin['password_hash'], $preparedUser['password_hash'])) fail(401, 'Bitte melde dich erneut an.');
            $factoryReset = $action === 'factory-reset';
            // Preserve abuse counters. Reset is a game operation, not a rate-limit bypass.
            reset_evening($factoryReset);
            if ($factoryReset) clear_authentication();
            else authenticate_session($admin['id'], true);
            query('DELETE FROM attempts WHERE bucket=?', [rate_bucket('reset-account', norm($admin['name']))]);
            break;
        default:
            fail(404, 'Unbekannte Funktion.');
    }
    record_presence(true);
    $auditGeneration = (int)current_event()['generation'];
    $db->commit();
    if (in_array($action, ['pizza-settings', 'recording-phrases', 'recording-enabled', 'recording-delete', 'sound-enabled', 'sound-delete', 'admin-role', 'bingo-settings', 'question-settings', 'question-rules', 'election-start', 'election-close', 'election-eligibility', 'certificate-settings', 'setup', 'registration', 'registration-pin', 'presentation-access', 'present', 'reveal', 'ceremony-step', 'ceremony-focus', 'ceremony-finish', 'pools', 'delete-user', 'reset', 'factory-reset', 'test-evening', 'reset-user-password'], true)) {
        audit_admin_action($action, $auditActorId ?? ($id ?? null), $auditGeneration);
    }
    touch_session();
    echo encode(public_state(($_GET['view'] ?? '') === 'stage'));
} catch (JsonException $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    http_response_code(400);
    echo json_encode(['error' => 'Die Anfrage enthält ungültiges JSON.']);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    // Never log exception arguments, SQL parameters, raw input or secrets.
    error_log('VSTA ' . get_class($e) . ' at ' . basename($e->getFile()) . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['error' => 'Die Anfrage konnte nicht gespeichert werden. Bitte versuche es erneut.']);
}
