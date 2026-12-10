<?php
declare(strict_types=1);

const QUESTION_SOUND_MAX_BYTES = 3145728;
const QUESTION_SOUND_MAX_SECONDS = 15;

function sound_slot(mixed $slot): int {
    if (!is_string($slot) || !preg_match('/\A(?:[1-9]|10)\z/', $slot)) fail(422, 'Wähle einen Soundplatz von 1 bis 10.');
    return (int)$slot;
}

// Bounded, structural parsing only. Strip metadata and never execute an external decoder.
function normalize_question_sound(string $data, string $format, int $maxSeconds = QUESTION_SOUND_MAX_SECONDS): array {
    $bad = static fn() => fail(422, 'Ungültige Audiodatei. Bitte als MP3 oder unkomprimierte PCM-WAV (8/16 Bit, Mono/Stereo) exportieren.');
    $size = strlen($data); $seconds = 0;
    if ($format === 'wav') {
        if ($size < 44 || substr($data,0,4) !== 'RIFF' || substr($data,8,4) !== 'WAVE' || unpack('V',substr($data,4,4))[1] + 8 !== $size) $bad();
        $fmt = null; $pcm = null;
        for ($offset=12; $offset<$size;) {
            if ($offset+8>$size) $bad();
            $kind=substr($data,$offset,4); $length=unpack('V',substr($data,$offset+4,4))[1]; $offset+=8;
            if ($offset+$length>$size) $bad();
            if ($kind==='fmt ') {
                if ($fmt!==null || $length<16) $bad();
                $fmt=unpack('vcodec/vchannels/Vrate/Vbytes/vblock/vbits',substr($data,$offset,16));
            } elseif ($kind==='data') { if ($pcm!==null) $bad(); $pcm=substr($data,$offset,$length); }
            $offset+=$length+($length%2);
            if ($offset>$size) $bad();
        }
        if (!$fmt || !$pcm || $fmt['codec']!==1 || !in_array($fmt['channels'],[1,2],true) || !in_array($fmt['bits'],[8,16],true) || $fmt['rate']<8000 || $fmt['rate']>48000) $bad();
        $block=intdiv($fmt['channels']*$fmt['bits'],8);
        if ($fmt['block']!==$block) $bad();
        if ($fmt['bytes']!==$fmt['rate']*$fmt['block'] || strlen($pcm)%$fmt['block']) $bad();
        $seconds=strlen($pcm)/$fmt['bytes'];
        $padding=strlen($pcm)%2 ? "\0" : '';
        $data='RIFF'.pack('V',36+strlen($pcm)+strlen($padding)).'WAVEfmt '.pack('VvvVVvv',16,1,$fmt['channels'],$fmt['rate'],$fmt['bytes'],$fmt['block'],$fmt['bits']).'data'.pack('V',strlen($pcm)).$pcm.$padding;
    } elseif ($format==='mp3') {
        $offset=0; $end=$size;
        if (substr($data,0,3)==='ID3') {
            if ($size<10 || !in_array(ord($data[3]),[2,3,4],true)) $bad();
            $length=0;for($i=6;$i<10;$i++){ $byte=ord($data[$i]);if($byte>127)$bad();$length=($length<<7)|$byte; }
            $offset=10+$length+((ord($data[3])===4 && (ord($data[5])&16))?10:0);
            if ($offset>$size) $bad();
        }
        if ($size>=128 && substr($data,-128,3)==='TAG') $end-=128;
        $start=$offset;$frames=0;
        while($offset<$end) {
            if ($offset+4>$end) $bad();
            $h=unpack('N',substr($data,$offset,4))[1];
            $version=($h>>19)&3;$layer=($h>>17)&3;$bitrate=($h>>12)&15;$rate=($h>>10)&3;
            if (($h&0xffe00000)!==0xffe00000 || $version===1 || $layer!==1 || $bitrate===0 || $bitrate===15 || $rate===3) $bad();
            $kbps=($version===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[$bitrate];
            $hz=[44100,48000,32000][$rate]/($version===3?1:($version===2?2:4));
            $length=(int)floor(($version===3?144:72)*$kbps*1000/$hz)+(($h>>9)&1);
            if ($length<4 || $offset+$length>$end) $bad();
            $seconds+=($version===3?1152:576)/$hz;$offset+=$length;$frames++;
            if ($seconds>$maxSeconds+0.1) fail(422,'Ein Sound darf höchstens '.$maxSeconds.' Sekunden dauern.');
        }
        if ($frames<2) $bad();
        $data=substr($data,$start,$end-$start);
    } else { $bad(); }
    if ($seconds<=0 || $seconds>$maxSeconds+0.1) fail(422,'Ein Sound darf höchstens '.$maxSeconds.' Sekunden dauern.');
    return ['data'=>$data,'durationMs'=>(int)round($seconds*1000)];
}

function question_audio_state(): array {
    $sounds=[];
    foreach(query('SELECT s.slot,s.name,s.format,s.bytes,s.duration_ms,s.version,COALESCE(o.enabled,1) AS enabled FROM question_sounds s LEFT JOIN question_sound_options o ON o.slot=s.slot ORDER BY s.slot') as $r) {
        $sounds[]=['slot'=>(int)$r['slot'],'name'=>$r['name'],'format'=>$r['format'],'bytes'=>(int)$r['bytes'],'durationMs'=>(int)$r['duration_ms'],'version'=>$r['version'],'enabled'=>(bool)$r['enabled']];
    }
    // Read cursor and events in one statement, so a concurrent request cannot
    // advance the cursor without its corresponding event in this response.
    $notification=query("SELECT setting_key,setting_value FROM settings WHERE setting_key IN ('question_sound_events','question_sound_sequence')")->fetchAll(PDO::FETCH_KEY_PAIR);
    $events=json_decode($notification['question_sound_events']??'[]',true);
    $recordings=[];
    foreach(query('SELECT r.id,r.user_id,r.owner_name,r.duration_ms,r.version,r.enabled,u.is_admin FROM player_recordings r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.owner_name,r.id') as $r) {
        $recordings[]=['id'=>$r['id'],'ownerId'=>$r['user_id'],'name'=>$r['owner_name'],'format'=>'wav','durationMs'=>(int)$r['duration_ms'],'version'=>$r['version'],'enabled'=>(bool)$r['enabled'],'archived'=>$r['user_id']===null,'adminOwner'=>(bool)$r['is_admin']];
    }
    return ['sounds'=>$sounds,'recordings'=>$recordings,'events'=>$events,'sequence'=>(int)($notification['question_sound_sequence']??0)];
}

function record_question_sound(string $runId, int $now): void {
    $seq=(int)(query("SELECT setting_value FROM settings WHERE setting_key='question_sound_sequence'")->fetchColumn() ?: 0)+1;
    $events=json_decode(query("SELECT setting_value FROM settings WHERE setting_key='question_sound_events'")->fetchColumn() ?: '[]',true);
    $events[]=['sequence'=>$seq,'runId'=>$runId,'createdAtMs'=>$now];
    save_setting('question_sound_sequence',(string)$seq);
    save_setting('question_sound_events',encode(array_slice($events,-64)));
}

function handle_question_sound_upload(): void {
    global $db,$config,$storage;
    if ($_SERVER['REQUEST_METHOD']!=='POST') fail(405,'POST wird erwartet.');
    $admin=require_user(true);
    if (($_SERVER['HTTP_SEC_FETCH_SITE']??'')==='cross-site' || (!local_development() && isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN']!==rtrim($config['public_origin'],'/'))) fail(403,'Diese Herkunft ist nicht erlaubt.');
    if (!hash_equals($_SESSION['csrf'],$_SERVER['HTTP_X_CSRF_TOKEN']??'')) fail(403,'Die Sitzung ist veraltet. Bitte lade die Seite neu.');
    if (($_SERVER['CONTENT_TYPE']??'')!=='application/octet-stream') fail(415,'Bitte verwende den Sound-Upload.');
    $slot=sound_slot($_SERVER['HTTP_X_SOUND_SLOT']??null);
    $format=$_SERVER['HTTP_X_FILE_TYPE']??'';
    if (!in_array($format,['mp3','wav'],true)) fail(422,'Erlaubt sind MP3 und WAV.');
    $bytes=(int)($_SERVER['CONTENT_LENGTH']??0);
    if ($bytes<8 || $bytes>QUESTION_SOUND_MAX_BYTES) fail(413,'Ein Sound darf höchstens 3 MB groß sein.');
    limit_requests([[rate_bucket('sound-upload-user',$admin['id']),30,600],[rate_bucket('sound-upload-global','global'),60,600]]);
    $data=file_get_contents('php://input',false,null,0,QUESTION_SOUND_MAX_BYTES+1);
    if (strlen($data)!==$bytes) fail(422,'Der Upload ist unvollständig.');
    $sound=normalize_question_sound($data,$format);
    $name=rawurldecode($_SERVER['HTTP_X_SOUND_NAME']??'Sound '.$slot);
    if (!mb_check_encoding($name,'UTF-8') || preg_match('/[\x00-\x1f\x7f]/u',$name)) fail(422,'Ungültiger Dateiname.');
    $name=mb_substr($name,0,100);
    $db->beginTransaction();query('UPDATE event SET id=id WHERE id=1');require_user(true);
    if (($_SERVER['HTTP_X_EVENT_GENERATION']??'')!==(string)current_event()['generation']) fail(409,'Der Abend wurde inzwischen zurückgesetzt. Bitte lade die Seite neu.');
    $old=query('SELECT version FROM question_sounds WHERE slot=?',[$slot])->fetchColumn() ?: '';
    if (!hash_equals($old,$_SERVER['HTTP_X_SOUND_VERSION']??'')) fail(409,'Dieser Soundplatz wurde inzwischen geändert. Bitte lade die Seite neu.');
    $enabled=query('SELECT enabled FROM question_sound_options WHERE slot=?',[$slot])->fetchColumn();
    $enabled=$enabled===false?1:(int)$enabled;
    if (disk_free_space($storage)<536870912) fail(507,'Der Speicher ist gerade voll.');
    query('DELETE FROM question_sounds WHERE slot=?',[$slot]);
    $statement=$db->prepare('INSERT INTO question_sounds (slot,name,format,bytes,duration_ms,version,data) VALUES (?,?,?,?,?,?,?)');
    foreach([$slot,$name,$format,strlen($sound['data']),$sound['durationMs'],bin2hex(random_bytes(16)),$sound['data']] as $i=>$value) $statement->bindValue($i+1,$value,$i===6?PDO::PARAM_LOB:(is_int($value)?PDO::PARAM_INT:PDO::PARAM_STR));
    $statement->execute();
    query('INSERT INTO question_sound_options (slot,enabled) VALUES (?,?)',[$slot,$enabled]);
    record_presence(true);$generation=(int)current_event()['generation'];$db->commit();
    audit_admin_action('sound-upload',$admin['id'],$generation);
    echo encode(public_state());
}

function serve_question_sound(): never {
    require_user(true);
    $slot=sound_slot($_GET['slot']??null);
    $version=$_GET['version']??null;
    if (!is_string($version) || !preg_match('/\A[a-f0-9]{32}\z/',$version)) fail(404,'Sound nicht gefunden.');
    $row=query('SELECT format,data FROM question_sounds WHERE slot=? AND version=?',[$slot,$version])->fetch();
    if (!$row) fail(404,'Sound nicht gefunden.');
    header('Content-Type: '.($row['format']==='mp3'?'audio/mpeg':'audio/wav'));
    header('Cache-Control: private, no-store');
    header('Content-Length: '.strlen($row['data']));
    echo $row['data'];exit;
}
