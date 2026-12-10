<?php
declare(strict_types=1);

function save_setting(string $key, string $value): void
{
    query('DELETE FROM settings WHERE setting_key=?', [$key]);
    query('INSERT INTO settings (setting_key,setting_value) VALUES (?,?)', [$key, $value]);
}

function ceremony_state(): array
{
    $saved = query("SELECT setting_value FROM settings WHERE setting_key='ceremony'")->fetchColumn();
    // Already revealed evenings from older versions stay revealed.
    return $saved !== false ? json_decode($saved, true) : ['presentation' => 3, 'words' => 3, 'complete' => true, 'focus' => 'presentation', 'revision' => 0];
}

function ceremony_results(): array
{
    $saved = query("SELECT setting_value FROM settings WHERE setting_key='ceremony_results'")->fetchColumn();
    return $saved !== false ? json_decode($saved, true) : calculate_results();
}

/** Dense ranks: equal official scores share a step, then the next score follows. */
function ceremony_ranking(array $results, string $kind): array
{
    $ranking = [];
    foreach ($results as $result) {
        if ($kind === 'presentation' && $result['average'] === null) continue;
        $ranking[] = ['id' => $result['id'], 'name' => $result['name'], 'score' => $kind === 'presentation' ? round($result['average'], 2) : $result['hits']];
    }
    usort($ranking, fn($a, $b) => ($b['score'] <=> $a['score']) ?: strcmp($a['name'], $b['name']));
    $rank = 0; $previous = null;
    foreach ($ranking as &$row) {
        if ($previous === null || abs($row['score'] - $previous) > 0.000001) $rank++;
        $previous = $row['score'];
        $row['rank'] = $rank;
    }
    unset($row);
    return $ranking;
}

function public_ceremony(array $results): array
{
    $ceremony = ceremony_state();
    $out = ['complete' => $ceremony['complete'], 'focus' => $ceremony['focus'], 'revision' => $ceremony['revision'], 'rankings' => []];
    foreach (['presentation', 'words'] as $kind) {
        $step = (int)$ceremony[$kind];
        $ranking = ceremony_ranking($results, $kind);
        $podium = [];
        foreach ([1, 2, 3] as $rank) {
            $visible = $step >= 4 - $rank;
            // No hidden IDs, scores, tie counts or even occupancy in the response.
            $podium[] = ['rank' => $rank, 'revealed' => $visible, 'winners' => $visible ? array_values(array_filter($ranking, fn($r) => $r['rank'] === $rank)) : []];
        }
        $out['rankings'][$kind] = ['step' => $step, 'podium' => $podium];
        if ($ceremony['complete']) $out['rankings'][$kind]['all'] = $ranking;
    }
    return $out;
}
