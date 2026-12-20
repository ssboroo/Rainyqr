# RAINY QR Secure

## Хувийн Outlook болон байгууллагын Microsoft 365

1. [Microsoft Entra](https://entra.microsoft.com/) дотор App registrations → New registration сонгоно. Supported account types хэсэгт “Accounts in any organizational directory and personal Microsoft accounts” сонгож Web redirect URI-д `https://YOUR_DOMAIN/auth/callback` оруулна. Локал туршилтад `http://localhost:8080/auth/callback` ашиглана.
2. Microsoft Graph → Delegated permissions хэсэгт `User.Read`, `Mail.Send` сонгоно. Байгууллага шаарддаг бол админ зөвшөөрөл олгоно. Certificates & secrets хэсгээс хугацаатай нууц үүсгэнэ.
3. Серверийн .env файлд `AUTH_MODE=outlook` тавина. `MS_CLIENT_ID` нь Application ID, `MS_CLIENT_SECRET` нь нууцын Value. Нууц утгыг чат, GitHub, суулгацад бүү оруул. Хуучин QR_KEY-г хадгална. Шинэ суулгалтад доорх санамсаргүй түлхүүр үүсгэх командыг ашиглана. ADMIN_PASSWORD_HASH, SMTP шаардлагагүй.
4. [Сервер байршуулалт](docs/deploy.md) дагуу HTTPS домэйнээ тохируулна. PUBLIC_ORIGIN нь бүртгэсэн буцах хаягийн үндсэн хэсэгтэй таарна. Нэг серверийн процесс ажиллуулна. Веб хөтөч дээр Outlook-оор нэвтэрнэ. Хуучин Windows суулгац нь локал демо хэвээр.
5. Баримт сонгож имэйл хэсгийг дэлгэнэ. 2.8 МБ хүртэл PDF хавсаргах эсвэл 10 МиБ хүртэл баримтын QR зураг, холбоос илгээнэ. QR идэвхтэй байх шаардлагатай. Хавсралтад QR-ийн хугацаа, таталтын тоо үйлчлэхгүй. Outlook хүсэлт хүлээн авсан эсэхийг харуулна. Илгээсэн хавтас болон хүлээн авагчийн шуудангаар хүргэлтийг шалгана.

Ажилтны жагсаалт шаардлагагүй. Хувийн Outlook болон аль ч байгууллагын Microsoft 365 хаягаар нэвтэрнэ. Хүн бүр зөвхөн өөрийн PDF, QR болон түүхийг удирдана. Шинэчлэхийн өмнө сангаа нөөцөлнө. Өмнөх дундын сангийн баримтууд legacy эзэмшилд хадгалагдах бөгөөд шинэ бүртгэлд автоматаар шилжихгүй. Хуучин идэвхтэй QR холбоосууд хүчинтэй хэвээр байна. 30 хоног болон 5 баримтын хязгаар энэ горимд үйлчлэхгүй. Нэвтрэлт хамгийн ихдээ нэг цаг үргэлжилнэ. Гарахад сервер тухайн нэвтрэлтийн токеныг устгана. Дараагийн нэвтрэлтээр хаягаа сонгоно. QR холбоос авсан хүн бүр нэвтрэхгүйгээр үзэх боломжтой.

## Нууц үгтэй хуучин демо

Нэг байгууллагад зориулсан PDF түгээх систем. Админ PDF оруулж, QR PNG татах эсвэл холбоос хуулж илгээнэ. Хүлээн авагч утасны камераар QR уншуулж, бүртгэлгүйгээр PDF үзэж татна.

**Демо орчинд нууц баримт ашиглахгүй.** QR болон холбоосыг авсан хүн бүр ашиглаж, цааш дамжуулж болно.

## Windows демо суулгац татах

[**RAINY QR Secure · Obsidian — Windows x64 (.exe)**](https://github.com/ssboroo/Rainyqr/releases/download/v1.0.0-obsidian/RAINY-QR-Secure-Obsidian-Setup-x64.exe)

Windows 10/11 x64-д зориулсан суулгац. Татсан EXE-г ажиллуулсны дараа Start цэснээс **RAINY QR Secure**-ийг нээнэ. Админ самбар Windows программын цонхонд ажиллана. Суулгац тоон гарын үсэггүй тул Windows нийтлэгчийг танихгүй гэж анхааруулж болно.

[Windows ашиглах заавар](windows/README.md) · [Хувилбар ба SHA-256](https://github.com/ssboroo/Rainyqr/releases/tag/v1.0.0-obsidian)

## Ажиллуулах

Node.js 24, npm шаардлагатай.

    npm ci
    cp .env.example .env
    node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
    read -rs RAINY_PASSWORD
    printf '%s' "$RAINY_PASSWORD" | node src/password.ts
    unset RAINY_PASSWORD

Нууц үгээ терминалд бичээд Enter дарна. Санамсаргүй утгыг QR_KEY, нууц үгийн hash-ийг ADMIN_PASSWORD_HASH болгон .env файлд оруулна. Нууц үг 14–128 тэмдэгттэй байна.

    npm start

[Админ хуудас](http://localhost:8080) дээр ADMIN_USERNAME болон нууц үгээрээ нэвтэрнэ.

    npm test
    npx playwright install chromium
    npm run test:browser

PostgreSQL дээр ижил suite ажиллуулахдаа туршилтын database URL-г RAINY_TEST_DATABASE_URL орчны хувьсагчаар өгнө. Тест тусдаа түр schema ашиглана.

## Архитектур

- Node.js 24, TypeScript сервер, Express, HTML/CSS, браузерын JavaScript. Нэг origin, тусдаа frontend build шаардахгүй.
- PDF viewer нь PDF.js ашиглан хуудсыг браузер дотор дүрсэлж, PDF-г тусдаа цонхонд нээх боломж олгоно. SQLite локалд, PostgreSQL серверт. [001 migration](migrations/001.sql) анхны асаалтаар хүснэгт үүсгэнэ. PDF байт, QR, бүртгэл нэг database snapshot-д багтана.
- QR-д 32 санамсаргүй байт ашиглана. SHA-256 hash-аар шалгана. Админ ижил QR-г дахин татахад AES-256-GCM шифрлэсэн хувийг ашиглана. Түлхүүрийг database болон эх кодоос тусад нь хадгална.
- Таталтын хязгаар болон демоны багтаамжийг өгөгдлийн сангийн гүйлгээ дотор шалгана. Preview-ээр браузерт ирсэн файлыг браузерын өөрийн цэсээр хадгалж болдог. QR хүчингүй болголт өмнө татсан хуулбарт нөлөөлөхгүй.
- Нэг админ, тав хүртэл PDF, database анх үүссэнээс 30 хоног. Хугацаа дуусахад PDF оруулах, QR үүсгэх, солих, тохируулахыг хаана. Хүчинтэй хуучин QR нь өөрийн хугацаа, төлөв, таталтын хязгаараар ажиллана. Баримт автоматаар устахгүй.
- Session, IP rate limiter нэг процессын санах ойд байна. Асаах бүрд дахин нэвтэрнэ. Дэмод нэг app replica ажиллуулна. Windows админ программ серверийн HTTPS холболт болон одоогийн админ нэвтрэлтийн урсгалыг ашиглана.

## Гарын авлага

- [Суулгалт, HTTPS байршуулалт, утсаар шалгах](docs/deploy.md)
- [Админы гарын авлага](docs/admin.md)
- [Аюулгүй байдал ба лиценз](docs/security.md)
- [Нөөцлөлт ба сэргээх](docs/backup.md)
