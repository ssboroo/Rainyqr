# Суулгалт ба байршуулалт

## Локал Docker demo

[README](../README.md)-ийн дагуу .env үүсгэнэ.

    docker compose -f compose.yaml -f compose.local.yaml up --build -d

[http://localhost:8080](http://localhost:8080) дээр админ нэвтэрнэ. Энэ тохиргоо loopback-д холбогдоно. Утаснаас QR уншуулахын тулд доорх HTTPS байршуулалтыг ашиглана.

## Linux VPS эсвэл байгууллагын сервер

1. Docker Engine, Compose v2, Certbot суулгана. DNS A/AAAA-г сервер рүү зааж, TCP 80/443 портыг нээнэ.
2. .env дотор RAINY_DOMAIN-д hostname, POSTGRES_PASSWORD-д URL-safe санамсаргүй нууц үг, бусад шаардлагатай тохиргоог оруулна. Нууц үг үүсгэхдээ openssl rand -hex 24 ашиглаж болно. .env-д chmod 600 тохируулна.
3. Nginx асаахаас өмнө сертификат авна.

    sudo certbot certonly --standalone -d YOUR_DOMAIN
    docker compose -f compose.yaml -f compose.prod.yaml config --quiet
    docker compose -f compose.yaml -f compose.prod.yaml up --build -d

Өгөгдлийн сан болон аппын порт Docker-ийн дотоод сүлжээнд байна. Proxy бодит IP болон HTTPS төлөвийг өөрөө тавина. URL-д токен агуулагддаг тул Nginx access log унтарсан. CDN, нэмэлт proxy, мониторинг ашиглавал бүрэн URL бүртгэхгүй.

Certbot standalone сунгалтад 80-р порт сул байх шаардлагатай. Nginx-ийг түр зогсоож, дараа нь асаах pre/post hook тохируулна эсвэл DNS challenge ашиглана. Сунгасны дараа ажиллаж буй Nginx-д шинэ сертификатыг уншуулна.

Байгууллагын нэрийг ORGANIZATION_NAME-аар тохируулна. Өөр лого ашиглах бол Docker override дээр PNG-г read-only байдлаар аппд mount хийгээд ORGANIZATION_LOGO_PNG-д доторх замыг оруулна.

## Утсаар шалгах

1. Админаар жишээ PDF оруулж QR PNG татна. Админ session-гүй тусдаа утсаар дэлгэц дээрх QR-г камераар уншуулна.
2. Windows Chrome, Edge, Android Chrome, iPhone Safari дээр нэр, хэмжээ, preview, шинэ цонхонд нээх, татах үйлдлийг шалгана.
3. Админ бүртгэлд QR нээлт, PDF preview, таталт харагдахыг шалгана. QR хүчингүй болгосны дараа шинэ хүсэлт хаагдахыг шалгана.

## Байгууллагын имэйл холбох

Имэйл үйлчилгээ үзүүлэгчээс SMTP сервер, порт, илгээх хаяг, шаардлагатай бол SMTP нэр ба нууц үгийг авна. .env-д SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USER, SMTP_PASSWORD-г тохируулж аппыг дахин асаана. SMTP_FROM нь үйлчилгээ үзүүлэгчийн зөвшөөрсөн байгууллагын хаяг байх ёстой. Порт 465 дээр шууд TLS, бусад порт дээр STARTTLS шаардана. Зөвшөөрөлтэй аппын нууц үг эсвэл SMTP-д зориулсан эрх ашиглана. Нууц утгыг репозиторт оруулахгүй.

Үндсэн домэйнд SPF, DKIM, DMARC тохиргоог имэйл үйлчилгээ үзүүлэгчийн өгсөн мэдээллээр баталгаажуулна. Админ самбараас өөрийн туршилтын хаяг руу QR илгээж, имэйл хүлээн авалт, хавсралт, QR холбоосыг шалгана.
