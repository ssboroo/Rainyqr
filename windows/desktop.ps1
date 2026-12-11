$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase,System.Net.Http
$root = $env:RAINY_DESKTOP_DIR
$data = Join-Path $env:LOCALAPPDATA 'RAINY QR Secure'
[IO.Directory]::CreateDirectory($data) | Out-Null
$settings = Join-Path $data 'desktop.env'
$local = 'http://127.0.0.1:8080'
$node = Join-Path $root 'node.exe'
$script:client = $null
$script:service = $null
$script:current = $null
$script:qr = $null
$script:csrf = ''
$script:origin = ''
$guard = [Threading.Mutex]::new($false,'Local\RainyQrSecureDesktop')
try { $acquired = $guard.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
if (-not $acquired) { $guard.Dispose(); throw 'RAINY QR Secure цонх аль хэдийн нээлттэй байна.' }

function Send-Api($method, $path, $content = $null, [switch]$Binary) {
    $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($method), $script:origin + '/api/admin' + $path)
    try {
        if ($null -ne $content) {
            if ($content -is [Net.Http.HttpContent]) { $request.Content = $content }
            else { $request.Content = [Net.Http.StringContent]::new(($content | ConvertTo-Json -Compress), [Text.Encoding]::UTF8, 'application/json') }
        }
        if ($method -ne 'GET') { [void]$request.Headers.TryAddWithoutValidation('Origin', $script:origin) }
        if ($script:csrf) { [void]$request.Headers.TryAddWithoutValidation('X-CSRF-Token', $script:csrf) }
        $response = $script:client.SendAsync($request).GetAwaiter().GetResult()
        try {
            if ($response.IsSuccessStatusCode) {
                if ($Binary) { return ,$response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult() }
                $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                if ($text) { return ($text | ConvertFrom-Json) }
                return
            }
            $message = $null
            try { $message = ($response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json).error } catch {}
            if (-not $message) { $message = 'Серверийн хариу: ' + [int]$response.StatusCode }
            throw $message
        } finally { $response.Dispose() }
    } finally { $request.Dispose() }
}

function Start-Local($password) {
    if (-not (Test-Path -LiteralPath $settings)) {
        if ($password.Length -lt 14 -or $password.Length -gt 128 -or $password.Contains([char]10) -or $password.Contains([char]13)) {
            throw 'Анх удаа ашиглахдаа 14–128 тэмдэгттэй админ нууц үг оруулна уу.'
        }
        $initializer = [Diagnostics.ProcessStartInfo]::new($node, 'src/password.ts')
        $initializer.WorkingDirectory = $root
        $initializer.UseShellExecute = $false
        $initializer.CreateNoWindow = $true
        $initializer.RedirectStandardInput = $true
        $initializer.RedirectStandardOutput = $true
        $initializer.RedirectStandardError = $true
        $process = [Diagnostics.Process]::Start($initializer)
        try {
            $encoded = [Text.Encoding]::UTF8.GetBytes($password)
            $process.StandardInput.BaseStream.Write($encoded, 0, $encoded.Length)
            [Array]::Clear($encoded, 0, $encoded.Length)
            $process.StandardInput.Close()
            $hash = $process.StandardOutput.ReadToEnd().Trim()
            $process.WaitForExit()
            if ($process.ExitCode -ne 0 -or $hash -notmatch '^[0-9a-f]{32}:[0-9a-f]{128}$') { throw 'Админ нууц үг хадгалж чадсангүй.' }
        } finally { $process.Dispose() }
        $keyBytes = [byte[]]::new(32)
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($keyBytes) } finally { $random.Dispose() }
        $key = [BitConverter]::ToString($keyBytes).Replace('-', '').ToLowerInvariant()
        [IO.File]::WriteAllText($settings, "ADMIN_USERNAME=admin`nADMIN_PASSWORD_HASH=$hash`nQR_KEY=$key`n", [Text.UTF8Encoding]::new($false))
    }
    if ($script:service -and -not $script:service.HasExited) { return }
    $probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,8080)
    try { $probe.Start() } catch { throw '8080 портыг өөр программ ашиглаж байна. Түүнийг хаагаад дахин оролдоно уу.' } finally { $probe.Stop() }
    $start = [Diagnostics.ProcessStartInfo]::new($node, ('--env-file="' + $settings + '" src/server.ts'))
    $start.WorkingDirectory = $root
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.EnvironmentVariables['HOST'] = '127.0.0.1'
    $start.EnvironmentVariables['PORT'] = '8080'
    $start.EnvironmentVariables['PUBLIC_ORIGIN'] = $local
    $start.EnvironmentVariables['DATABASE_URL'] = ''
    $start.EnvironmentVariables['SQLITE_PATH'] = Join-Path $data 'rainy.sqlite'
    $start.EnvironmentVariables['TRUST_PROXY'] = ''
    $start.EnvironmentVariables['NODE_ENV'] = 'desktop'
    foreach ($keyName in @('ADMIN_USERNAME','ADMIN_PASSWORD_HASH','QR_KEY','SMTP_HOST','SMTP_PORT','SMTP_FROM','SMTP_USER','SMTP_PASSWORD')) { $start.EnvironmentVariables.Remove($keyName) }
    $script:service = [Diagnostics.Process]::Start($start)
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        if ($script:service.HasExited) { throw 'Локал сервер ассангүй. desktop.env тохиргоог шалгана уу.' }
        $tcp = [Net.Sockets.TcpClient]::new()
        try { $tcp.Connect('127.0.0.1',8080); return } catch { Start-Sleep -Milliseconds 100 } finally { $tcp.Dispose() }
    }
    throw 'Локал серверийн хариу хүлээх хугацаа дууслаа.'
}

[xml]$markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="RAINY QR Secure · Windows" Width="1160" Height="790" MinWidth="880" MinHeight="680" WindowStartupLocation="CenterScreen" Background="#F3F4F6" FontFamily="Segoe UI" FontSize="14">
  <Window.Resources>
    <Style TargetType="Button"><Setter Property="Padding" Value="12,7"/><Setter Property="Margin" Value="0,0,8,6"/><Setter Property="Background" Value="#EDF0F4"/><Setter Property="BorderBrush" Value="#CFD6DF"/></Style>
    <Style TargetType="TextBox"><Setter Property="Padding" Value="6"/><Setter Property="Margin" Value="0,4,0,8"/></Style>
  </Window.Resources>
  <Grid>
    <Grid.RowDefinitions><RowDefinition Height="72"/><RowDefinition Height="*"/><RowDefinition Height="40"/></Grid.RowDefinitions>
    <Border Background="#101722" Padding="24,14">
      <StackPanel Orientation="Horizontal"><Image Name="BrandMark" Width="42" Height="42" Margin="0,0,12,0"/><StackPanel><TextBlock Text="RAINY QR Secure" Foreground="White" FontSize="25" FontWeight="Bold"/><TextBlock Text="WINDOWS DESKTOP  ·  FREE DEMO" Foreground="#C6A978" FontSize="12"/></StackPanel></StackPanel>
    </Border>
    <Border Name="LoginPane" Grid.Row="1" Background="White" CornerRadius="10" Padding="24" Width="460" VerticalAlignment="Center">
      <StackPanel>
        <TextBlock Text="Админ нэвтрэх" FontSize="24" FontWeight="Bold" Margin="0,0,0,12"/>
        <TextBlock Text="Серверийн хаяг"/>
        <TextBox Name="Server" Text="http://127.0.0.1:8080"/>
        <TextBlock Text="Локал демо эсвэл байгууллагын HTTPS сервер ашиглана." TextWrapping="Wrap" Foreground="#536780" Margin="0,0,0,8"/>
        <TextBlock Text="Нэвтрэх нэр"/><TextBox Name="Username" Text="admin"/>
        <TextBlock Text="Нууц үг"/><PasswordBox Name="Password" Padding="6" Margin="0,4,0,8"/>
        <TextBlock Name="SetupHint" TextWrapping="Wrap" Foreground="#536780" Margin="0,0,0,8"/>
        <Button Name="Login" Content="Нэвтрэх" Background="#202C3B" Foreground="White" BorderBrush="#202C3B" IsDefault="True" HorizontalAlignment="Left"/>
      </StackPanel>
    </Border>
    <Grid Name="MainPane" Grid.Row="1" Margin="18" Visibility="Collapsed">
      <Grid.ColumnDefinitions><ColumnDefinition Width="*"/><ColumnDefinition Width="380"/></Grid.ColumnDefinitions>
      <Grid Margin="0,0,12,0">
        <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="*"/></Grid.RowDefinitions>
        <TextBlock Name="Totals" FontWeight="SemiBold" Margin="0,0,0,8" TextWrapping="Wrap"/>
        <WrapPanel Grid.Row="1"><Button Name="Upload" Content="+ PDF оруулах" Background="#202C3B" Foreground="White" BorderBrush="#202C3B"/><Button Name="Refresh" Content="Шинэчлэх"/><Button Name="Logout" Content="Гарах"/></WrapPanel>
        <TabControl Grid.Row="2">
          <TabItem Header="PDF баримт">
            <DataGrid Name="Documents" IsReadOnly="True" AutoGenerateColumns="False" SelectionMode="Single" CanUserAddRows="False">
              <DataGrid.Columns><DataGridTextColumn Header="Баримтын нэр" Binding="{Binding Name}" Width="*"/><DataGridTextColumn Header="Хэмжээ" Binding="{Binding Size}" Width="Auto"/><DataGridTextColumn Header="QR" Binding="{Binding State}" Width="Auto"/></DataGrid.Columns>
            </DataGrid>
          </TabItem>
          <TabItem Header="Хандалтын бүртгэл">
            <DataGrid Name="Events" IsReadOnly="True" AutoGenerateColumns="False" CanUserAddRows="False">
              <DataGrid.Columns><DataGridTextColumn Header="Огноо" Binding="{Binding Time}" Width="Auto"/><DataGridTextColumn Header="Баримт" Binding="{Binding Name}" Width="*"/><DataGridTextColumn Header="Үйлдэл" Binding="{Binding Action}" Width="Auto"/><DataGridTextColumn Header="Төлөв" Binding="{Binding Result}" Width="Auto"/><DataGridTextColumn Header="IP" Binding="{Binding IP}" Width="Auto"/><DataGridTextColumn Header="Төхөөрөмж" Binding="{Binding Device}" Width="Auto"/></DataGrid.Columns>
            </DataGrid>
          </TabItem>
        </TabControl>
      </Grid>
      <Border Grid.Column="1" Background="White" Padding="14" CornerRadius="10">
        <ScrollViewer VerticalScrollBarVisibility="Auto">
          <StackPanel Name="DetailsPane" IsEnabled="False">
            <TextBlock Name="DocTitle" Text="Баримт сонгоно уу" FontSize="18" FontWeight="Bold" TextWrapping="Wrap"/>
            <TextBlock Name="DocInfo" Foreground="#536780" TextWrapping="Wrap" Margin="0,5,0,5"/>
            <Image Name="QrPicture" Width="180" Height="180" HorizontalAlignment="Center" RenderOptions.BitmapScalingMode="NearestNeighbor"/>
            <WrapPanel><Button Name="SaveQr" Content="QR PNG"/><Button Name="CopyQr" Content="Холбоос хуулах"/><Button Name="SavePdf" Content="PDF хадгалах"/></WrapPanel>
            <WrapPanel><Button Name="Viber" Content="Viber"/><Button Name="Telegram" Content="Telegram"/></WrapPanel>
            <TextBlock Name="LocalHint" Foreground="#536780" TextWrapping="Wrap"/>
            <TextBlock Text="Имэйл хүлээн авагч"/><TextBox Name="Email" MaxLength="254"/>
            <Button Name="SendEmail" Content="Имэйл илгээх" HorizontalAlignment="Left"/>
            <TextBlock Text="Баримтын нэр"/><TextBox Name="RenameText" MaxLength="180"/>
            <Button Name="Rename" Content="Нэр хадгалах" HorizontalAlignment="Left"/>
            <TextBlock Text="QR дуусах огноо, цаг (ж. 2027-02-01 16:30)"/><TextBox Name="Expiry"/>
            <TextBlock Text="Таталтын дээд тоо"/><TextBox Name="MaxDownloads"/>
            <WrapPanel><Button Name="SaveSettings" Content="Тохиргоо хадгалах"/><Button Name="Rotate" Content="QR солих"/><Button Name="Revoke" Content="QR хүчингүй"/></WrapPanel>
            <Button Name="Delete" Content="PDF устгах" HorizontalAlignment="Left" Foreground="#A32436"/>
          </StackPanel>
        </ScrollViewer>
      </Border>
    </Grid>
    <Border Grid.Row="2" Background="#E8EBF0" Padding="18,8"><TextBlock Name="Status" Text="Дэмод нууц баримт ашиглахгүй." TextTrimming="CharacterEllipsis"/></Border>
  </Grid>
</Window>
'@
$window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($markup))
$controls = @{}
foreach ($element in $markup.SelectNodes('//*[@Name]')) { $name = $element.GetAttribute('Name'); $controls[$name] = $window.FindName($name) }
$brandPath = Join-Path $root 'public\brand.png'
$brandImage = [Windows.Media.Imaging.BitmapImage]::new([Uri]::new($brandPath))
$window.Icon = $brandImage
$controls.BrandMark.Source = $brandImage
if (-not (Test-Path -LiteralPath $settings)) { $controls.SetupHint.Text = 'Локал анхны нэвтрэлтэд admin нэрээр өөрийн 14–128 тэмдэгттэй шинэ нууц үгийг оруулна.' }
$labels = @{active='Идэвхтэй';revoked='Хүчингүй';expired='Хугацаа дууссан';limit='Хязгаарт хүрсэн';open='QR нээсэн';preview='PDF үзсэн';download='PDF татсан';login='Нэвтэрсэн';upload='PDF оруулсан';email='Имэйл илгээсэн';rename='Нэр сольсон';delete='PDF устгасан';revoke='QR хүчингүй';rotate='QR сольсон';settings='QR тохиргоо'}

function Confirm-Action($text) { return [Windows.MessageBox]::Show($window,$text,'RAINY QR Secure','YesNo','Question') -eq 'Yes' }
function Show-Document {
    $item = $controls.Documents.SelectedItem
    $script:current = $item
    $script:qr = $null
    $controls.QrPicture.Source = $null
    $controls.DetailsPane.IsEnabled = $null -ne $item
    if (-not $item) { $controls.DocTitle.Text = 'Баримт сонгоно уу'; $controls.DocInfo.Text = ''; return }
    $controls.DocTitle.Text = $item.Name
    $controls.DocInfo.Text = "$($item.State) · $($item.Raw.downloads) таталт"
    $controls.DocInfo.ToolTip = 'SHA-256 ' + $item.Raw.checksum
    $controls.RenameText.Text = $item.Name
    $controls.Expiry.Text = $(if ($item.Raw.expires) { [DateTimeOffset]::FromUnixTimeMilliseconds([long]$item.Raw.expires).LocalDateTime.ToString('yyyy-MM-dd HH:mm') } else { '' })
    $controls.MaxDownloads.Text = [string]$item.Raw.max_downloads
    foreach ($name in @('SaveQr','CopyQr','Viber','Telegram','SendEmail')) { $controls[$name].IsEnabled = $false }
    $controls.Revoke.IsEnabled = $item.Raw.status -ne 'revoked'
    if ($item.Raw.status -ne 'active') { return }
    $script:qr = Send-Api GET ("/documents/" + $item.Id + '/link')
    $bytes = [Convert]::FromBase64String($script:qr.png.Split(',')[1])
    $stream = [IO.MemoryStream]::new($bytes)
    try {
        $bitmap = [Windows.Media.Imaging.BitmapImage]::new()
        $bitmap.BeginInit()
        $bitmap.CacheOption = 'OnLoad'
        $bitmap.StreamSource = $stream
        $bitmap.EndInit()
        $controls.QrPicture.Source = $bitmap
    } finally { $stream.Dispose() }
    $controls.SaveQr.IsEnabled = $true
    $controls.CopyQr.IsEnabled = $true
    $public = $script:origin -ne $local
    $controls.Viber.IsEnabled = $public
    $controls.Telegram.IsEnabled = $public
    $controls.SendEmail.IsEnabled = $public -and [bool]$script:state.mailFrom
    $controls.LocalHint.Text = $(if (-not $public) { 'Локал QR зөвхөн энэ компьютерт ажиллана. Түгээхийн тулд HTTPS серверт нэвтэрнэ.' } elseif (-not $script:state.mailFrom) { 'Байгууллагын имэйлд серверийн SMTP тохиргоо шаардлагатай.' } else { 'Илгээгч · ' + $script:state.mailFrom })
}
function Refresh-Data {
    $selected = if ($script:current) { $script:current.Id }
    $script:state = Send-Api GET '/state'
    $script:csrf = $script:state.csrf
    $expired = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$script:state.demoEnds
    $controls.Upload.IsEnabled = (-not $expired) -and @($script:state.documents).Count -lt 5
    $controls.Rotate.IsEnabled = -not $expired
    $controls.SaveSettings.IsEnabled = -not $expired
    $active = @($script:state.documents | Where-Object status -eq 'active').Count
    $controls.Totals.Text = "$(@($script:state.documents).Count) / 5 PDF   ·   $active идэвхтэй QR   ·   $([int]$script:state.totals.open) хандалт   ·   $([int]$script:state.totals.download) таталт"
    if ($expired) { $controls.Totals.Text += '   ·   Демо хугацаа дууссан' }
    $controls.Documents.ItemsSource = @($script:state.documents | ForEach-Object { [pscustomobject]@{Id=$_.id;Name=$_.name;Size=('{0:N0} KB' -f [Math]::Ceiling($_.size/1024));State=$labels[$_.status];Raw=$_} })
    $controls.Events.ItemsSource = @($script:state.logs | ForEach-Object { [pscustomobject]@{Time=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$_.occurred).LocalDateTime.ToString('yyyy-MM-dd HH:mm'); Name=$_.document_name;Action=$labels[$_.action];Result=$(if ($_.success) {'Амжилттай'} else {'Амжилтгүй'});IP=$_.ip;Device=$_.agent} })
    if ($selected) { $controls.Documents.SelectedItem = $controls.Documents.ItemsSource | Where-Object Id -eq $selected | Select-Object -First 1 }
}
$handlers = @{}
function Bind-Click($name,$action) {
    $handlers[$name] = $action
    $controls[$name].Add_Click({
        param($sender,$eventArgs)
        try { & $handlers[$sender.Name] } catch { $controls.Status.Text = $_.Exception.Message }
    })
}
function Save-Bytes($bytes,$name,$filter) {
    $picker = [Microsoft.Win32.SaveFileDialog]::new()
    $picker.Filter = $filter
    $picker.FileName = $name
    if ($picker.ShowDialog($window)) { [IO.File]::WriteAllBytes($picker.FileName,$bytes); $controls.Status.Text = 'Файл хадгалагдлаа.' }
}

try {
    Bind-Click Login {
        $inputUri = [Uri]::new($controls.Server.Text.Trim().TrimEnd('/'), [UriKind]::Absolute)
        $normalized = $inputUri.GetLeftPart([UriPartial]::Authority)
        if ($inputUri.UserInfo -or $inputUri.Query -or $inputUri.Fragment -or $inputUri.AbsolutePath -ne '/' -or ($normalized -ne $local -and $inputUri.Scheme -ne 'https')) {
            throw 'Байгууллагын HTTPS origin эсвэл http://127.0.0.1:8080 оруулна уу.'
        }
        if ($normalized -eq $local) {
            if (-not (Test-Path -LiteralPath $settings) -and $controls.Username.Text -ne 'admin') { throw 'Анхны локал нэвтрэх нэр admin байна.' }
            Start-Local $controls.Password.Password
        }
        if ($script:client) { $script:client.Dispose() }
        $handler = [Net.Http.HttpClientHandler]::new()
        $handler.AllowAutoRedirect = $false
        $handler.UseProxy = $normalized -ne $local
        $script:client = [Net.Http.HttpClient]::new($handler)
        $script:client.Timeout = [TimeSpan]::FromSeconds(30)
        $script:origin = $normalized
        $script:csrf = ''
        $session = Send-Api POST '/login' @{username=$controls.Username.Text;password=$controls.Password.Password}
        $script:csrf = $session.csrf
        $controls.Password.Clear()
        Refresh-Data
        $controls.LoginPane.Visibility = 'Collapsed'
        $controls.MainPane.Visibility = 'Visible'
        $controls.Status.Text = 'Админ нэвтэрлээ. QR-г авсан хүн бүр баримтыг нээж болно.'
    }
    Bind-Click Logout {
        Send-Api POST '/logout' @{}
        $script:csrf = ''
        $controls.MainPane.Visibility = 'Collapsed'
        $controls.LoginPane.Visibility = 'Visible'
    }
    Bind-Click Refresh { Refresh-Data }
    $controls.Documents.Add_SelectionChanged({ try { Show-Document } catch { $controls.Status.Text = $_.Exception.Message } })
    Bind-Click Upload {
        $picker = [Microsoft.Win32.OpenFileDialog]::new()
        $picker.Filter = 'PDF (*.pdf)|*.pdf'
        if ($picker.ShowDialog($window)) {
            $file = Get-Item -LiteralPath $picker.FileName
            if ($file.Length -gt 10MB) { throw 'PDF 10 MB-аас их байна.' }
            $multipart = [Net.Http.MultipartFormDataContent]::new()
            $part = [Net.Http.ByteArrayContent]::new([IO.File]::ReadAllBytes($file.FullName))
            $part.Headers.ContentType = [Net.Http.Headers.MediaTypeHeaderValue]::new('application/pdf')
            $multipart.Add($part,'pdf',$file.Name)
            $created = Send-Api POST '/documents' $multipart
            Refresh-Data
            $controls.Documents.SelectedItem = $controls.Documents.ItemsSource | Where-Object Id -eq $created.id | Select-Object -First 1
        }
    }
    Bind-Click Rename { Send-Api PATCH ("/documents/" + $script:current.Id) @{name=$controls.RenameText.Text}; Refresh-Data }
    Bind-Click SavePdf {
        $name = $script:current.Name
        if (-not $name.EndsWith('.pdf',[StringComparison]::OrdinalIgnoreCase)) { $name += '.pdf' }
        $name = $name -replace '[<>:"/\\|?*]', '_'
        Save-Bytes (Send-Api GET ("/documents/" + $script:current.Id + '/preview') -Binary) $name 'PDF (*.pdf)|*.pdf'
    }
    Bind-Click SaveQr { Save-Bytes ([Convert]::FromBase64String($script:qr.png.Split(',')[1])) 'rainy-qr.png' 'PNG (*.png)|*.png' }
    Bind-Click CopyQr { [Windows.Clipboard]::SetText($script:qr.url); $controls.Status.Text = 'Холбоос хуулагдлаа.' }
    Bind-Click Viber { Start-Process ('viber://forward?text=' + [Uri]::EscapeDataString($script:current.Name + [Environment]::NewLine + $script:qr.url)) }
    Bind-Click Telegram { Start-Process ('tg://msg_url?url=' + [Uri]::EscapeDataString($script:qr.url) + '&text=' + [Uri]::EscapeDataString($script:current.Name)) }
    Bind-Click SendEmail {
        Send-Api POST ("/documents/" + $script:current.Id + '/email') @{to=$controls.Email.Text.Trim()}
        $controls.Email.Clear()
        $controls.Status.Text = 'Имэйлийг SMTP сервер хүлээн авлаа.'
        Refresh-Data
    }
    function Change-Qr($action) {
        $payload = @{action=$action}
        if ($action -ne 'revoke') {
            $payload.expires = if ($controls.Expiry.Text.Trim()) { [DateTimeOffset]::ParseExact($controls.Expiry.Text.Trim(),'yyyy-MM-dd HH:mm',[Globalization.CultureInfo]::InvariantCulture).ToUniversalTime().ToString('o') } else { $null }
            $payload.maxDownloads = $controls.MaxDownloads.Text.Trim()
        }
        Send-Api POST ("/documents/" + $script:current.Id + '/link') $payload
        Refresh-Data
    }
    Bind-Click SaveSettings { Change-Qr 'settings' }
    Bind-Click Rotate { if (Confirm-Action 'Одоогийн QR-г хүчингүй болгож шинээр үүсгэх үү?') { Change-Qr 'rotate' } }
    Bind-Click Revoke { if (Confirm-Action 'Энэ QR-г хүчингүй болгох уу?') { Change-Qr 'revoke' } }
    Bind-Click Delete { if (Confirm-Action 'Энэ PDF баримтыг устгах уу?') { Send-Api DELETE ("/documents/" + $script:current.Id); Refresh-Data } }
    $window.ShowDialog() | Out-Null
} finally {
    if ($script:client) { $script:client.Dispose() }
    if ($script:service) {
        if (-not $script:service.HasExited) { $script:service.Kill(); $script:service.WaitForExit(3000) | Out-Null }
        $script:service.Dispose()
    }
    $guard.ReleaseMutex()
    $guard.Dispose()
}
