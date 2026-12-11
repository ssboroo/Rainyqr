# Нөөцлөх ба сэргээх

Backup-д PDF, QR hash, шифрлэсэн QR, бүртгэл багтана. Backup-ыг шифрлэсэн, хандалтын эрхтэй хадгалалтад тавина. QR_KEY болон нууц тохиргоог тусдаа хадгална. Ижил домэйн дээр сэргээвэл хуучин QR ажиллах боломжтой.

## SQLite

Аппыг зогсоож, SQLite CLI-аар snapshot авна.

    sqlite3 data/rainy.sqlite ".backup 'rainy-backup.sqlite'"
    sqlite3 rainy-backup.sqlite "PRAGMA integrity_check;"

Сэргээхдээ snapshot-ыг шинэ хавтасны rainy.sqlite болгон хуулж, SQLITE_PATH-ийг түүн рүү заана. Тохирох QR_KEY-тай асаана. Docker ашиглавал SQLite CLI-тай түр контейнерт database volume-ийг mount хийж дээрх командыг ажиллуулна.

## PostgreSQL

    docker compose -f compose.yaml -f compose.prod.yaml exec -T db pg_dump -Fc -U rainy -d rainy > rainy.dump
    docker compose -f compose.yaml -f compose.prod.yaml exec -T db createdb -U rainy rainy_restore
    docker compose -f compose.yaml -f compose.prod.yaml exec -T db pg_restore --exit-on-error --single-transaction -U rainy -d rainy_restore < rainy.dump

Тусгаарласан аппын DATABASE_URL-ийг сэргээсэн өгөгдлийн сан руу зааж, баримтын тоо, SHA-256, QR, бүртгэлийг шалгана. Дараа нь үндсэн үйлчилгээний холболтыг солино. Демо эхэлсэн огноо backup-тай хамт сэргээгдэнэ. Сүүлийн snapshot-оос хойш хүчингүй болгосон QR-г сэргээсний дараа дахин хүчингүй болгоно.
