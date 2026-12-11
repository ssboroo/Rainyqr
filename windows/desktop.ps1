$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
$root = $env:RAINY_DESKTOP_DIR
$data = Join-Path $env:LOCALAPPDATA 'RAINY QR Secure'
[IO.Directory]::CreateDirectory($data) | Out-Null
$settings = Join-Path $data 'desktop.env'
$connection = Join-Path $data 'desktop-origin.txt'
$local = 'http://127.0.0.1:8080'
$node = Join-Path $root 'node.exe'
$script:service = $null
$guard = [Threading.Mutex]::new($false,'Local\RainyQrSecureDesktop')
try { $acquired = $guard.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
if (-not $acquired) { $guard.Dispose(); throw 'RAINY QR Secure цонх аль хэдийн нээлттэй байна.' }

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
    if ([IO.File]::ReadAllText($settings) -match '(?m)^\s*(?:export\s+)?ORGANIZATION_NAME\s*=') {
        $start.EnvironmentVariables.Remove('ORGANIZATION_NAME')
    } else {
        $start.EnvironmentVariables['ORGANIZATION_NAME'] = 'RAINY Studio'
    }
    foreach ($keyName in @('ADMIN_USERNAME','ADMIN_PASSWORD_HASH','QR_KEY','SMTP_HOST','SMTP_PORT','SMTP_FROM','SMTP_USER','SMTP_PASSWORD')) { $start.EnvironmentVariables.Remove($keyName) }
    $script:service = [Diagnostics.Process]::Start($start)
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        if ($script:service.HasExited) { throw 'Локал сервер ассангүй. desktop.env тохиргоог шалгана уу.' }
        $tcp = [Net.Sockets.TcpClient]::new()
        try { $tcp.Connect('127.0.0.1',8080); return } catch { Start-Sleep -Milliseconds 100 } finally { $tcp.Dispose() }
    }
    throw 'Локал серверийн хариу хүлээх хугацаа дууслаа.'
}

function Get-Origin([string]$value) {
    $uri = [Uri]::new($value.Trim(), [UriKind]::Absolute)
    $origin = $uri.GetLeftPart([UriPartial]::Authority)
    if ($uri.UserInfo -or $uri.Query -or $uri.Fragment -or $uri.AbsolutePath -ne '/' -or
        ($origin -ne $local -and $uri.Scheme -ne 'https')) {
        throw 'Байгууллагын HTTPS хаяг эсвэл http://127.0.0.1:8080 оруулна уу.'
    }
    return $origin
}

function Connect-Desktop {
    $saved = if (Test-Path -LiteralPath $connection) { Get-Origin ([IO.File]::ReadAllText($connection)) } else { $local }
    $modifier = [Windows.Input.Keyboard]::Modifiers
    $needsSetup = -not (Test-Path -LiteralPath $connection) -or
        ($saved -eq $local -and -not (Test-Path -LiteralPath $settings)) -or
        ($modifier -band [Windows.Input.ModifierKeys]::Shift)
    if (-not $needsSetup) {
        if ($saved -eq $local) { Start-Local '' }
        return $saved
    }
    [xml]$markup = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="RAINY QR Secure" Width="520" SizeToContent="Height" ResizeMode="NoResize" WindowStartupLocation="CenterScreen" Background="#F3F4F6" FontFamily="Segoe UI" FontSize="14">
  <StackPanel Margin="24">
    <TextBlock Text="RAINY QR Secure" FontSize="25" FontWeight="Bold" Foreground="#101722" Margin="0,0,0,12"/>
    <TextBlock Text="Байгууллагын HTTPS хаяг эсвэл локал демоны хаяг оруулна уу." TextWrapping="Wrap"/>
    <TextBox Name="Server" Margin="0,6,0,14" Padding="8"/>
    <StackPanel Name="PasswordPanel">
      <TextBlock Text="Локал admin нууц үг (14–128 тэмдэгт)"/>
      <PasswordBox Name="Password" Margin="0,4,0,10" Padding="8"/>
      <TextBlock Text="Нууц үг давтах"/>
      <PasswordBox Name="ConfirmPassword" Margin="0,4,0,10" Padding="8"/>
    </StackPanel>
    <TextBlock Name="Status" Foreground="#982E38" TextWrapping="Wrap" Margin="0,0,0,8"/>
    <Button Name="Open" Content="Үргэлжлүүлэх" IsDefault="True" Padding="12,8" Background="#202C3B" Foreground="White" HorizontalAlignment="Left"/>
  </StackPanel>
</Window>
'@
    $dialog = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($markup))
    $serverBox = $dialog.FindName('Server')
    $passwordBox = $dialog.FindName('Password')
    $confirmBox = $dialog.FindName('ConfirmPassword')
    $passwordPanel = $dialog.FindName('PasswordPanel')
    $status = $dialog.FindName('Status')
    $serverBox.Text = $saved
    $passwordPanel.Visibility = if ($saved -eq $local -and -not (Test-Path -LiteralPath $settings)) { 'Visible' } else { 'Collapsed' }
    $serverBox.Add_TextChanged({
        $isLocal = $serverBox.Text.Trim().TrimEnd('/') -eq $local
        $passwordPanel.Visibility = if ($isLocal -and -not (Test-Path -LiteralPath $settings)) { 'Visible' } else { 'Collapsed' }
    })
    $dialog.Add_Loaded({ $serverBox.Focus() | Out-Null })
    $dialog.FindName('Open').Add_Click({
        try {
            $origin = Get-Origin $serverBox.Text
            if ($origin -eq $local) {
                if (-not (Test-Path -LiteralPath $settings) -and $passwordBox.Password -cne $confirmBox.Password) { throw 'Хоёр нууц үг таарахгүй байна.' }
                Start-Local $passwordBox.Password
            }
            $passwordBox.Clear()
            $confirmBox.Clear()
            [IO.File]::WriteAllText($connection, $origin, [Text.UTF8Encoding]::new($false))
            $dialog.DialogResult = $true
        } catch { $status.Text = $_.Exception.Message }
    })
    if ($dialog.ShowDialog() -eq $true) { return Get-Origin ([IO.File]::ReadAllText($connection)) }
}

function Get-WebView {
    $sdk = Join-Path $root 'webview'
    $env:PATH = $sdk + ';' + $env:PATH
    Add-Type -Path (Join-Path $sdk 'Microsoft.Web.WebView2.Core.dll')
    Add-Type -Path (Join-Path $sdk 'Microsoft.Web.WebView2.Wpf.dll')
    try {
        [void][Microsoft.Web.WebView2.Core.CoreWebView2Environment]::GetAvailableBrowserVersionString()
    } catch {
        $install = [Windows.MessageBox]::Show('Windows-д WebView2 Runtime хэрэгтэй байна. Одоо Microsoft-оос суулгах уу?', 'RAINY QR Secure', 'YesNo', 'Question')
        if ($install -ne 'Yes') { throw 'WebView2 Runtime суулгасны дараа программыг нээнэ үү.' }
        $runtime = Start-Process -FilePath (Join-Path $sdk 'MicrosoftEdgeWebview2Setup.exe') -ArgumentList '/silent','/install' -Wait -PassThru
        if ($runtime.ExitCode -ne 0) { throw 'WebView2 Runtime суулгаж чадсангүй. Windows-ийн интернэт холболтыг шалгана уу.' }
        try { [void][Microsoft.Web.WebView2.Core.CoreWebView2Environment]::GetAvailableBrowserVersionString() }
        catch { throw 'WebView2 Runtime олдсонгүй. Программыг дахин нээнэ үү.' }
    }
}

function Same-Origin([string]$address) {
    $uri = $null
    return [Uri]::TryCreate($address, [UriKind]::Absolute, [ref]$uri) -and
        $uri.GetLeftPart([UriPartial]::Authority) -eq $script:origin -and -not $uri.UserInfo
}

function New-DesktopWindow([string]$address, [bool]$primary) {
    $window = [Windows.Window]::new()
    $window.Title = 'RAINY QR Secure'
    $window.Width = 1280
    $window.Height = 840
    $window.MinWidth = 420
    $window.MinHeight = 500
    $window.WindowStartupLocation = 'CenterScreen'
    $window.Icon = [Windows.Media.Imaging.BitmapImage]::new([Uri]::new((Join-Path $root 'public\brand.png')))
    if ($primary) { $window.WindowState = 'Maximized' }
    $view = [Microsoft.Web.WebView2.Wpf.WebView2]::new()
    $properties = [Microsoft.Web.WebView2.Wpf.CoreWebView2CreationProperties]::new()
    $properties.UserDataFolder = Join-Path $data 'WebView2'
    $view.CreationProperties = $properties
    $window.Content = $view
    $view.Add_CoreWebView2InitializationCompleted({
        param($sender,$event)
        if (-not $event.IsSuccess) {
            [Windows.MessageBox]::Show($event.InitializationException.Message, 'RAINY QR Secure', 'OK', 'Error') | Out-Null
            return
        }
        $core = $sender.CoreWebView2
        $core.Settings.AreHostObjectsAllowed = $false
        $core.Settings.IsWebMessageEnabled = $false
        $core.Settings.AreDevToolsEnabled = $false
        $core.Settings.AreDefaultContextMenusEnabled = $false
        $core.Add_NavigationStarting({
            param($web,$navigation)
            $viber = $navigation.IsUserInitiated -and $navigation.Uri.StartsWith('viber://forward?text=',[StringComparison]::OrdinalIgnoreCase)
            if (-not $viber -and -not (Same-Origin $navigation.Uri)) { $navigation.Cancel = $true }
        })
        $core.Add_NewWindowRequested({
            param($web,$popup)
            $popup.Handled = $true
            if (-not $popup.IsUserInitiated) { return }
            if (Same-Origin $popup.Uri) {
                $child = New-DesktopWindow $popup.Uri $false
                if ($script:mainWindow) { $child.Owner = $script:mainWindow }
                $child.Show()
                return
            }
            $uri = $null
            if ([Uri]::TryCreate($popup.Uri,[UriKind]::Absolute,[ref]$uri) -and
                $uri.Scheme -eq 'https' -and $uri.Host -eq 't.me' -and $uri.AbsolutePath -eq '/share/url' -and -not $uri.UserInfo) {
                Start-Process $uri.AbsoluteUri
            }
        })
        $core.Add_LaunchingExternalUriScheme({
            param($web,$external)
            if (-not $external.IsUserInitiated -or -not $external.Uri.StartsWith('viber://forward?text=',[StringComparison]::OrdinalIgnoreCase)) {
                $external.Cancel = $true
            }
        })
    })
    $window.Add_Closed({
        param($closed,$event)
        if ($closed.Content) { $closed.Content.Dispose() }
    })
    $view.Source = [Uri]::new($address)
    return $window
}

try {
    Get-WebView
    $script:origin = Connect-Desktop
    if ($script:origin) {
        $script:mainWindow = New-DesktopWindow ($script:origin + '/') $true
        $script:mainWindow.ShowDialog() | Out-Null
    }
} finally {
    if ($script:service) {
        if (-not $script:service.HasExited) { $script:service.Kill(); $script:service.WaitForExit(3000) | Out-Null }
        $script:service.Dispose()
    }
    $guard.ReleaseMutex()
    $guard.Dispose()
}
