<?php
declare(strict_types=1);

const PLAYER_RECORDING_MAX_BYTES = 1440044;
const PLAYER_RECORDING_LIMIT = 200;
function recordings_enabled(): bool {
    return query("SELECT setting_value FROM settings WHERE setting_key='recordings_enabled'")->fetchColumn()!=='0';
}
function recording_max_seconds(): int {
    $value=query("SELECT setting_value FROM settings WHERE setting_key='recording_max_seconds'")->fetchColumn();
    return $value===false ? 5 : max(1,min(30,(int)$value));
}

function initial_recording_phrases(): array {
    return ['Gestatten Sie eine Zwischenfrage?','Möchten Sie eine Zwischenfrage aus den Reihen der Opposition zulassen?','Herr Kollege, darf ich Ihnen eine Zwischenfrage stellen?','Wären Sie bereit, eine kritische Zwischenfrage zuzulassen?','Gestatten Sie eine Zwischenfrage der AfD-Fraktion?','Darf ich Sie an dieser Stelle kurz unterbrechen?','Wären Sie so freundlich, eine Zwischenfrage zuzulassen?','Sind Sie überhaupt bereit, sich einer Zwischenfrage zu stellen?','Würden Sie jetzt endlich eine Zwischenfrage zulassen?','Haben Sie Angst vor einer Zwischenfrage?','Gestatten Sie eine Zwischenfrage zur sachlichen Richtigstellung?','Darf ich bezüglich Ihrer letzten Aussage eine Nachfrage stellen?','Wäre es unter Umständen möglich, dass auch ich einmal zu Wort komme?','Entschuldigung, darf man hier überhaupt noch Fragen stellen?','Muss ich erst einen schriftlichen Antrag einreichen, um Ihnen eine Frage stellen zu dürfen?','Wollen Sie mich eigentlich absichtlich ignorieren, oder gestatten Sie mir noch eine Zwischenfrage?','Könnten Sie bitte kurz aufhören zu reden, damit ich meine Frage stellen kann?','Wäre es angesichts meines fortgeschrittenen Alters möglich, dass Sie meine Zwischenfrage noch zu meinen Lebzeiten zulassen?','Meine Frau sagt gerade, ich soll mich kürzer fassen. Würden Sie deshalb bitte eine Zwischenfrage zulassen?','Ich habe mittlerweile vergessen, was ich fragen wollte. Darf ich trotzdem eine Zwischenfrage stellen?'];
}
function recording_phrase_choice(string $id): ?array {
    return query('SELECT p.id,p.text FROM recording_phrases p JOIN recording_phrase_choices c ON c.phrase_id=p.id WHERE c.user_id=?',[$id])->fetch() ?: null;
}
function recording_phrase_state(array $user): array {
    $rows=query('SELECT p.id,p.text,c.user_id,u.name FROM recording_phrases p LEFT JOIN recording_phrase_choices c ON c.phrase_id=p.id LEFT JOIN users u ON u.id=c.user_id ORDER BY p.text')->fetchAll();
    $seconds=recording_max_seconds();$enabled=recordings_enabled();$version=hash('sha256',encode([$seconds,$enabled,array_map(fn($r)=>[$r['id'],$r['text']],$rows)]));
    return ['version'=>$version,'maxSeconds'=>$seconds,'enabled'=>$enabled,'choice'=>recording_phrase_choice($user['id']),'items'=>array_values(array_map(fn($r)=>$user['is_admin']?['id'=>$r['id'],'text'=>$r['text'],'ownerId'=>$r['user_id'],'ownerName'=>$r['name']]:['id'=>$r['id'],'text'=>$r['text']],array_filter($rows,fn($r)=>$user['is_admin']||$r['user_id']===null||$r['user_id']===$user['id'])))];
}
// Caller holds the same event lock as upload/reset. Unique phrase_id also enforces exclusivity in SQL.
function choose_recording_phrase(array $input): void {
    $user=require_user(false,false,true);
    if (!recordings_enabled()) fail(403,'Die Aufnahmefunktion ist vom Admin ausgeschaltet.');
    if ($user['is_admin']) fail(403,'Nur Spieler wählen einen Aufnahmesatz.');
    if (($input['generation']??null)!==(int)current_event()['generation']) fail(409,'Der Abend wurde inzwischen zurückgesetzt.');
    $id=$input['phraseId']??null;$expected=$input['expectedId']??null;
    if (!is_string($id)||!is_string($expected)) fail(422,'Bitte einen Satz wählen.');
    $choice=recording_phrase_choice($user['id']);
    if (($choice['id']??'')!==$expected) fail(409,'Deine Satzwahl wurde in einem anderen Fenster geändert.');
    if (player_recording($user['id']) && $choice && $choice['id']!==$id) fail(409,'Dein bestätigter Satz bleibt dir zugeordnet. Du kannst ihn neu aufnehmen.');
    if (!query('SELECT id FROM recording_phrases WHERE id=?',[$id])->fetchColumn()) fail(409,'Dieser Satz steht nicht mehr zur Verfügung.');
    $owner=query('SELECT user_id FROM recording_phrase_choices WHERE phrase_id=?',[$id])->fetchColumn();
    if ($owner && $owner!==$user['id']) fail(409,'Diesen Satz hat gerade jemand anderes gewählt. Bitte einen anderen auswählen.');
    query('DELETE FROM recording_phrase_choices WHERE user_id=?',[$user['id']]);
    query('INSERT INTO recording_phrase_choices (user_id,phrase_id) VALUES (?,?)',[$user['id'],$id]);
}
function save_recording_phrases(array $input): void {
    $admin=require_user(true);$current=recording_phrase_state($admin);
    if (($input['version']??null)!==$current['version']) fail(409,'Die Satzliste wurde inzwischen geändert. Bitte neu laden.');
    $seconds=$input['maxSeconds']??recording_max_seconds();
    $enabled=$input['enabled']??recordings_enabled();
    if (!is_bool($enabled)) fail(422,'Ungültige Aufnahmefreigabe.');
    if (!is_int($seconds)||$seconds<1||$seconds>30) fail(422,'Die Aufnahmedauer muss zwischen 1 und 30 ganzen Sekunden liegen.');
    $terms=$input['terms']??null;
    if (!is_array($terms)||!array_is_list($terms)||count($terms)<1||count($terms)>200) fail(422,'Bitte 1 bis 200 Sätze eintragen.');
    $clean=[];
    foreach($terms as $term){
        if (!is_string($term)||!mb_check_encoding($term,'UTF-8')) fail(422,'Ungültiger Satz.');
        $term=trim($term);
        if (mb_strlen($term)<3||mb_strlen($term)>200||preg_match('/[\x00-\x1f\x7f]/u',$term)) fail(422,'Jeder Satz braucht 3 bis 200 Zeichen ohne Zeilenumbrüche.');
        $key=norm($term);if (isset($clean[$key])) fail(422,'Ein Satz kommt mehrfach vor. Bitte Dopplungen entfernen.');$clean[$key]=$term;
    }
    foreach($current['items'] as $row){
        $key=norm($row['text']);
        if ($row['ownerId']!==null && (!isset($clean[$key])||$clean[$key]!==$row['text'])) fail(409,'Ein bereits reservierter Satz darf nicht geändert oder entfernt werden: '.$row['text']);
        if (!isset($clean[$key])) query('DELETE FROM recording_phrases WHERE id=?',[$row['id']]);
        else {query('UPDATE recording_phrases SET text=? WHERE id=?',[$clean[$key],$row['id']]);unset($clean[$key]);}
    }
    foreach($clean as $term) query('INSERT INTO recording_phrases (id,text) VALUES (?,?)',[bin2hex(random_bytes(16)),$term]);
    save_setting('recording_max_seconds',(string)$seconds);
    save_setting('recordings_enabled',$enabled?'1':'0');
}

function player_recording(string $userId): ?array {
    $r=query('SELECT id,version,duration_ms,enabled FROM player_recordings WHERE user_id=?',[$userId])->fetch();
    return $r ? ['id'=>$r['id'],'version'=>$r['version'],'durationMs'=>(int)$r['duration_ms'],'enabled'=>(bool)$r['enabled']] : null;
}
function require_recording(array $user): void {
    if (recordings_enabled() && !$user['is_admin'] && !player_recording($user['id'])) fail(403,'Bitte vervollständige zuerst deine Akte mit einer Sprachaufnahme.');
}
function recording_admin_state(): array {
    return query('SELECT u.id,u.name,r.id AS recording_id,r.duration_ms,r.version,r.enabled FROM users u LEFT JOIN player_recordings r ON r.user_id=u.id WHERE u.is_admin=0 AND NOT EXISTS (SELECT 1 FROM test_talks t WHERE t.user_id=u.id) ORDER BY u.name')->fetchAll();
}
function handle_player_recording_upload(): void {
    global $db,$config,$storage;
    if ($_SERVER['REQUEST_METHOD']!=='POST') fail(405,'POST wird erwartet.');
    $user=require_user(false,false,true);
    if ($user['is_admin']) fail(403,'Die Aufnahme gehört zu einem Spielerkonto.');
    if (!recordings_enabled()) fail(403,'Die Aufnahmefunktion ist vom Admin ausgeschaltet.');
    if (($_SERVER['HTTP_SEC_FETCH_SITE']??'')==='cross-site' || (!local_development() && isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN']!==rtrim($config['public_origin'],'/'))) fail(403,'Diese Herkunft ist nicht erlaubt.');
    if (!hash_equals($_SESSION['csrf'],$_SERVER['HTTP_X_CSRF_TOKEN']??'')) fail(403,'Die Sitzung ist veraltet. Bitte lade die Seite neu.');
    if (($_SERVER['CONTENT_TYPE']??'')!=='application/octet-stream') fail(415,'Bitte verwende die Aufnahmefunktion.');
    $bytes=(int)($_SERVER['CONTENT_LENGTH']??0);
    if ($bytes<44 || $bytes>PLAYER_RECORDING_MAX_BYTES) fail(413,'Die Aufnahmedatei ist zu groß. Erlaubt ist eine normalisierte WAV-Datei bis 30 Sekunden.');
    limit_requests([[rate_bucket('recording-upload-user',$user['id']),20,600],[rate_bucket('recording-upload-global','global'),200,600]]);
    $data=file_get_contents('php://input',false,null,0,PLAYER_RECORDING_MAX_BYTES+1);
    if (strlen($data)!==$bytes) fail(422,'Der Upload ist unvollständig.');
    $sound=normalize_question_sound($data,'wav',30);
    // Only the canonical, small browser-generated PCM representation is accepted.
    $fmt=unpack('vcodec/vchannels/Vrate/Vbytes/vblock/vbits',substr($sound['data'],20,16));
    $samples=(strlen($sound['data'])-44)/2;
    if ($fmt['channels']!==1 || $fmt['rate']!==24000 || $fmt['bits']!==16 || $samples<2400 || $samples>720000) fail(422,'Bitte eine Aufnahme zwischen 0,1 und 30 Sekunden verwenden (Mono-WAV, 24 kHz, 16 Bit).');
    $db->beginTransaction();query('UPDATE event SET id=id WHERE id=1');
    $user=require_user(false,false,true);
    if ($user['is_admin']) fail(403,'Die Aufnahme gehört zu einem Spielerkonto.');
    if (($_SERVER['HTTP_X_EVENT_GENERATION']??'')!==(string)current_event()['generation']) fail(409,'Der Abend wurde zurückgesetzt. Bitte lade die Seite neu.');
    if (!recordings_enabled()) fail(403,'Die Aufnahmefunktion ist vom Admin ausgeschaltet.');
    if ($samples>recording_max_seconds()*24000) fail(422,'Aktuell sind höchstens '.recording_max_seconds().' Sekunden erlaubt. Bitte kürzer neu aufnehmen.');
    $old=player_recording($user['id']);
    $choice=recording_phrase_choice($user['id']);
    if (!$choice || $choice['id']!==($_SERVER['HTTP_X_PHRASE_ID']??'')) fail(409,'Bitte zuerst einen freien Satz auswählen. Deine Aufnahme muss zu deiner aktuellen Satzwahl gehören.');
    if (($old['version']??'')!==($_SERVER['HTTP_X_SOUND_VERSION']??'')) fail(409,'Deine Aufnahme wurde inzwischen geändert. Bitte aktualisiere die Seite.');
    if ((!$old && (int)query('SELECT COUNT(*) FROM player_recordings')->fetchColumn()>=PLAYER_RECORDING_LIMIT) || disk_free_space($storage)<536870912) fail(507,'Der Aufnahme-Speicher ist voll. Bitte den Admin bitten, alte archivierte Sounds zu löschen.');
    $id=$old['id']??bin2hex(random_bytes(16));
    query('DELETE FROM player_recordings WHERE user_id=?',[$user['id']]);
    $s=$db->prepare('INSERT INTO player_recordings (id,user_id,owner_name,duration_ms,version,enabled,data) VALUES (?,?,?,?,?,?,?)');
    foreach([$id,$user['id'],$user['name'],$sound['durationMs'],bin2hex(random_bytes(16)),isset($old)?(int)$old['enabled']:1,$sound['data']] as $i=>$value) $s->bindValue($i+1,$value,$i===6?PDO::PARAM_LOB:(is_int($value)?PDO::PARAM_INT:PDO::PARAM_STR));
    $s->execute();record_presence(true);$db->commit();echo encode(public_state());
}
function serve_player_recording(): never {
    $user=require_user(false,false,true);
    $id=$_GET['id']??null;$version=$_GET['version']??null;
    if (!is_string($id)||!is_string($version)||!preg_match('/\A[a-f0-9]{32}\z/',$id)||!preg_match('/\A[a-f0-9]{32}\z/',$version)) fail(404,'Aufnahme nicht gefunden.');
    $r=query('SELECT user_id,data FROM player_recordings WHERE id=? AND version=?',[$id,$version])->fetch();
    if (!$r || (!$user['is_admin'] && $r['user_id']!==$user['id'])) fail(404,'Aufnahme nicht gefunden.');
    header('Content-Type: audio/wav');header('Cache-Control: private, no-store');header('Accept-Ranges: bytes');
    $data=$r['data'];$length=strlen($data);$start=0;$end=$length-1;
    // Native iOS media playback probes byte ranges. Authenticate before serving any bytes.
    // Unknown/multiple/malformed ranges and unverifiable If-Range fall back to the full file.
    $range=$_SERVER['HTTP_RANGE']??'';
    if (!isset($_SERVER['HTTP_IF_RANGE']) && preg_match('/\Abytes=([0-9]*)-([0-9]*)\z/',$range,$match) && ($match[1]!==''||$match[2]!=='')) {
        if ($match[1]==='') {$start=max(0,$length-(int)$match[2]);}
        else {$start=(int)$match[1];if($match[2]!=='')$end=min($end,(int)$match[2]);}
        if ($start>=$length||$end<$start) {
            http_response_code(416);header('Content-Range: bytes */'.$length);header('Content-Length: 0');exit;
        }
        http_response_code(206);header('Content-Range: bytes '.$start.'-'.$end.'/'.$length);
    }
    header('Content-Length: '.($end-$start+1));echo substr($data,$start,$end-$start+1);exit;
}
function modify_player_recording(string $action,array $input): void {
    require_user(true);
    $id=$input['id']??null;$version=$input['version']??null;
    if (!is_string($id)||!is_string($version)) fail(422,'Ungültige Aufnahme.');
    $r=query('SELECT version,enabled FROM player_recordings WHERE id=?',[$id])->fetch();
    if (!$r || $r['version']!==$version) fail(409,'Die Aufnahme wurde inzwischen geändert.');
    if ($action==='recording-delete') query('DELETE FROM player_recordings WHERE id=?',[$id]);
    else {
        if (!is_bool($input['enabled']??null)||!is_bool($input['expectedEnabled']??null)) fail(422,'Ungültige Auswahl.');
        if ((bool)$r['enabled']!==$input['expectedEnabled']) fail(409,'Die Auswahl wurde inzwischen geändert.');
        query('UPDATE player_recordings SET enabled=? WHERE id=?',[$input['enabled']?1:0,$id]);
    }
}
