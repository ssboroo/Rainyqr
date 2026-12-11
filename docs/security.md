# Аюулгүй байдал

| Хяналт | Хэрэгжилт |
| --- | --- |
| HTTPS | Production origin-д HTTPS шаардлагатай. Nginx TLS, HSTS. |
| Хувийн хадгалалт | PDF өгөгдлийн санд байрлана. Нийтийн endpoint QR hash, төлөв, хугацаа, хязгаар шалгана. |
| QR | CSPRNG 256 бит, URL-safe Base64, SHA-256 lookup, AES-256-GCM admin сэргээх хувь. |
| SQL, HTML | Параметртэй SQL, UI-д textContent, CSP, nosniff, same-origin frame, no-referrer. |
| Админ | Salt-тай scrypt, хугацаатай санамсаргүй session cookie, production Secure, HttpOnly, SameSite=Strict, Origin, CSRF, IP rate limit. |
| PDF | Хэмжээ 10 MB, MIME, нэр, PDF header, EOF болон үзэх, татах бүрд SHA-256 шалгана. |
| Audit | QR нээлт, PDF preview/таталт, админ нэвтрэлт ба удирдлага. Токен, нууц үг бүртгэхгүй. |
| Сэргээх | [Backup ба restore](backup.md). |

PDF signature шалгалт нь malware шинжилгээ хийхгүй. Дэмод байгууллагаас бэлтгэсэн жишээ PDF ашиглана. Таталтын дээд хязгаар зөвшөөрсөн attachment хүсэлтийг тоолно. Хүлээн авагч хадгалж дууссаныг сервер батлах боломжгүй.

Байршуулалтын өмнө нөөцөөс сэргээж туршина. Нэг app replica ашиглана. Байгууллага бүртгэлийн хандалт, нөөцлөлт, хадгалах хугацааг тогтооно. Демо бүртгэлийг автоматаар устгахгүй. Админ сүүлийн 100 үйлдэл харна.

## Лиценз

Шалгасан npm dependency MIT, ISC, Apache-2.0, BSD-3-Clause, MIT-0 болон SIL Open Font License 1.1 лицензтэй. Хувилбарууд package-lock.json-д түгжигдсэн. Хувилбар шинэчлэх бүрд шууд ба дам dependency-ийн лицензийг шалгана. Node, PostgreSQL, Nginx нь тусдаа runtime.
