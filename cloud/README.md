# RAINY QR Secure · Cloudflare

1. Cloudflare дээр R2 үйлчилгээг идэвхжүүлнэ. Үнэгүй хэмжээнээс давбал төлбөр гарна. Нийт бүртгэлтэй PDF-д 9 ГБ хязгаар тавьсан. Хүсэлт, бусад сан, бүртгэлгүй үлдсэн файлд энэ хязгаар хамаарахгүй.
2. Workers & Pages → Create application → Import a repository. GitHub-д зөвхөн ssboroo/Rainyqr санг сонгоно. Үндсэн салбар main, нэр rainy-qr-secure, үндсэн хавтас төслийн эхлэл. Build command хэсэгт npm ci, Deploy command хэсэгт npx wrangler@4.176.0 deploy оруулна. Node.js 24 ашиглана. Wrangler тохиргоогоор D1 болон R2-г үүсгэнэ. R2-г нийтэд нээлттэй болгохгүй.
3. Байршуулсны дараа Worker-ийн HTTPS хаягийг хуулна. Microsoft Entra-д олон байгууллага болон хувийн Microsoft бүртгэл дэмжих апп үүсгэнэ. Web redirect URI нь Worker-ийн хаягийн ард /auth/callback нэмсэн утга байна. Microsoft Graph delegated User.Read, Mail.Send эрх сонгоно.
4. Worker → Settings → Variables and Secrets хэсэгт MS_CLIENT_ID, MS_CLIENT_SECRET (Value), QR_KEY утгыг Secret хэлбэрээр, PUBLIC_ORIGIN утгыг эцсийн налуу зураасгүй HTTPS хаягаар хадгалж байршуулна. QR_KEY нь санамсаргүй 32 байтын 64 оронтой hex утга. Нууц үг үүсгэгчээр 0–9 ба a–f тэмдэгтээс үүсгэж нөөцөлнө. Соливол хуучин QR ажиллахгүй. Нууцуудаа GitHub код, чатад оруулахгүй.
5. /healthz хаяг 200 буцаасны дараа Outlook-оор нэвтэрч туршилтын PDF оруулна. Өөр төхөөрөмжөөр QR-г уншуулж татах, хүчингүй болгох, Outlook шууданг шалгана. QR-г авсан хүн бүр нээж чадна. Хуучин компьютерийн сан автоматаар шилжихгүй.

Туршилтыг төслийн үндсэн хавтсаас ажиллуулна.

    npm ci
    npm install --no-save --package-lock=false miniflare@4.20260730.0
    npx wrangler@4.176.0 deploy --dry-run --outdir .cloud-test
    node cloud/check.mjs .cloud-test

Энэ туршилт Microsoft-ын хариуг дуурайлгана. D1 болон R2 нь дотоод туршилтын сан байна.
