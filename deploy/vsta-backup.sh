#!/bin/sh
set -eu
umask 0077
install -d -m 700 /var/backups/vsta
task_dir=$(sudo -u vsta mktemp -d /srv/vsta/storage/tmp/backup.XXXXXX)
task_worker=0
cleanup() {
    rm -f -- "$task_dir/vsta.sqlite" "$task_dir/uploads.list"
    rmdir -- "$task_dir"
    if [ "$task_worker" = 1 ]; then systemctl start vsta-presentations.service; fi
}
trap cleanup EXIT
if systemctl is-active --quiet vsta-presentations.service; then
    task_worker=1
    systemctl stop vsta-presentations.service
fi
# Uploads are immutable after commit. With the pruner stopped, snapshot references stay valid.
sudo -u vsta sqlite3 /srv/vsta/storage/vsta.sqlite ".backup '$task_dir/vsta.sqlite'"
test "$(sudo -u vsta sqlite3 "$task_dir/vsta.sqlite" 'PRAGMA integrity_check;')" = ok
sqlite3 "$task_dir/vsta.sqlite" "SELECT id FROM presentation_uploads WHERE length(id)=32 AND id NOT GLOB '*[^0-9a-f]*';" | while IFS= read -r task_id; do
    printf 'presentations/%s\0' "$task_id"
done > "$task_dir/uploads.list"
task_target=/var/backups/vsta/vsta-$(date +%F).tar.gz
tar -czf "$task_target.tmp" -C /srv/vsta config.local.php -C "$task_dir" vsta.sqlite -C /srv/vsta/storage --null -T "$task_dir/uploads.list"
chmod 600 "$task_target.tmp"
mv -f -- "$task_target.tmp" "$task_target"
find /var/backups/vsta -maxdepth 1 -type f -name 'vsta-????-??-??.tar.gz' -mtime +7 -delete
