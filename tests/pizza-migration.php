<?php
// Offline migration check, restricted to throwaway test stores. Never accepts production paths.
declare(strict_types=1);
$target=realpath($argv[1]??'');$runtime=realpath(dirname(__DIR__).'/.runtime');
if(PHP_SAPI!=='cli'||!$target||!$runtime||!str_starts_with($target,$runtime.DIRECTORY_SEPARATOR.'security-'))exit(1);
putenv('VSTA_STORAGE='.$target);putenv('VSTA_DSN=sqlite:'.$target.'/vsta.sqlite');putenv('VSTA_CONFIG_FILE='.$target.'/config.php');
$db=new PDO('sqlite:'.$target.'/vsta.sqlite');$db->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);
if((int)$db->query('SELECT COUNT(*) FROM pizza_orders')->fetchColumn()!==0)exit(1);
$db->exec('DROP TABLE pizza_orders');
function snapshot(PDO $db): array {
    $result=[];
    foreach($db->query("SELECT name,sql FROM sqlite_master WHERE type='table' AND name<>'pizza_orders' ORDER BY name")->fetchAll(PDO::FETCH_ASSOC) as $table){
        $rows=$db->query('SELECT * FROM "'.str_replace('"','""',$table['name']).'"')->fetchAll(PDO::FETCH_NUM);
        $hashes=array_map(fn($row)=>hash('sha256',serialize($row)),$rows);sort($hashes);
        $result[$table['name']]=[$table['sql'],count($rows),hash('sha256',serialize($hashes))];
    }
    return $result;
}
$before=snapshot($db);unset($db);
require dirname(__DIR__).'/app/bootstrap.php';
$after=snapshot($db);
if($before!==$after||pizza_enabled()||(int)query('SELECT COUNT(*) FROM pizza_orders')->fetchColumn()!==0)exit(2);
echo json_encode(['unchangedTables'=>count($after),'users'=>$after['users'][1],'recordings'=>$after['player_recordings'][1],'pizzaEnabled'=>false]);
