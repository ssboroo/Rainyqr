# RAINY QR Secure Windows

Windows 10/11 x64 дээр Start цэснээс тусдаа Windows цонхоор ажиллах админ программ. Windows PowerShell 5.1, WPF болон суулгагдсан Microsoft Edge WebView2 ашиглана. Админ самбар Windows цонх дотор веб хувилбарын HTML, CSS, Inter фонт, QR болон PDF удирдлагыг тэр чигээр нь ашиглана. Node.js суулгацад багтсан. WebView2 Runtime байхгүй бол Windows программ Microsoft-оос суулгахыг санал болгоно.

## Локал демо

1. EXE setup ажиллуулна. Start цэснээс RAINY QR Secure нээнэ.
2. Анхны тохиргоонд http://127.0.0.1:8080-ийг сонгож, 14–128 тэмдэгттэй нууц үгээ үүсгэнэ. Админ самбарт admin нэр болон үүсгэсэн нууц үгээр нэвтэрнэ.
3. PDF оруулж, QR харж PNG татна. Локал QR холбоос нь энэ компьютерт ажиллана.
4. Өгөгдлийн сан, desktop.env тохиргоо нь %LOCALAPPDATA%\RAINY QR Secure хавтаст хадгалагдана. Windows Settings доторх uninstall нь эдгээрийг хадгална.

## Утас руу түгээх

[Сервер байршуулах заавар](../docs/deploy.md)-аар байгууллагын HTTPS сервер ажиллуулна. Windows программын анхны тохиргоонд HTTPS хаягийг оруулж, админ самбарт серверийн админ эрхээр нэвтэрнэ. Серверийн хаягийг дахин сонгохдоо программыг нээх үед Shift дарна. Сервер дээр оруулсан PDF-ийн QR-г бусдад илгээж болно. Имэйлд серверийн SMTP тохиргоо, Viber болон Telegram товчид Windows дээр тухайн апп шаардлагатай.

## Суулгацыг дахин бүтээх

Linux дээр Zig 0.12 dev (эсвэл дүйцэх Windows cross compiler), Node/npm, Python 3, curl, tar, unzip, zip ашиглана.

    ZIG=/path/to/zig windows/build-installer.sh /absolute/path/RAINY-QR-Secure-Setup-x64.exe

Суулгац per-user бөгөөд admin elevation шаардахгүй. Release-д code-signing гэрчилгээ өгөөгүй тохиолдолд Windows танигдаагүй нийтлэгчээр харуулж болно.
