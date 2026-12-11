# RAINY QR Secure Windows

Windows 10/11 x64 дээр Start цэснээс тусдаа Windows цонхоор ажиллах админ программ. Windows PowerShell 5.1 болон WPF ашиглана. Node.js суулгацад багтсан.

## Локал демо

1. EXE setup ажиллуулна. Start цэснээс RAINY QR Secure нээнэ.
2. Серверийн хаягт http://127.0.0.1:8080, нэвтрэх нэрд admin байна. Анх удаа 14–128 тэмдэгттэй нууц үг өөрөө оруулж **Нэвтрэх** дээр дарна.
3. PDF оруулж, QR харж PNG татна. Локал QR холбоос нь энэ компьютерт ажиллана.
4. Өгөгдлийн сан, desktop.env тохиргоо нь %LOCALAPPDATA%\RAINY QR Secure хавтаст хадгалагдана. Windows Settings доторх uninstall нь эдгээрийг хадгална.

## Утас руу түгээх

[Сервер байршуулах заавар](../docs/deploy.md)-аар байгууллагын HTTPS сервер ажиллуулна. Windows программын нэвтрэх цонхонд тэр HTTPS хаяг болон серверийн админ эрхээр нэвтэрнэ. Сервер дээр оруулсан PDF-ийн QR-г бусдад илгээж болно. Имэйлд серверийн SMTP тохиргоо, Viber болон Telegram товчид Windows дээр тухайн апп шаардлагатай.

## Суулгацыг дахин бүтээх

Linux дээр Zig 0.12 dev (эсвэл дүйцэх Windows cross compiler), Node/npm, Python 3, curl, tar, zip ашиглана.

    ZIG=/path/to/zig windows/build-installer.sh /absolute/path/RAINY-QR-Secure-Setup-x64.exe

Суулгац per-user бөгөөд admin elevation шаардахгүй. Release-д code-signing гэрчилгээ өгөөгүй тохиолдолд Windows танигдаагүй нийтлэгчээр харуулж болно.
