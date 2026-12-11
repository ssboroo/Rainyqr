$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
$root = $env:RAINY_DESKTOP_DIR
try {
    if ($env:RAINY_DESKTOP_UNINSTALL -eq '1') {
        if ([Windows.MessageBox]::Show('Remove RAINY QR Secure? Your PDF database and configuration will be kept.', 'RAINY QR Secure', 'OKCancel', 'Question') -ne 'OK') { return }
        $guard = [Threading.Mutex]::new($false,'Local\RainyQrSecureDesktop')
        try { $acquired = $guard.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
        if (-not $acquired) { throw 'Close RAINY QR Secure before uninstalling.' }
        Set-Location -LiteralPath $env:TEMP
        [Environment]::CurrentDirectory = $env:TEMP
        for ($i=0; $i -lt 20; $i++) {
            try { Remove-Item -LiteralPath $root -Recurse -Force; break } catch { if ($i -eq 19) { throw }; Start-Sleep -Milliseconds 100 }
        }
        foreach ($folder in @([Environment]::GetFolderPath('DesktopDirectory'),[Environment]::GetFolderPath('Programs'))) {
            Remove-Item -LiteralPath (Join-Path $folder 'RAINY QR Secure.lnk') -Force -ErrorAction SilentlyContinue
        }
        Remove-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RainyQrSecure' -Force -ErrorAction SilentlyContinue
        return
    }
    $nativeCode = [IO.File]::ReadAllText((Join-Path $root 'desktop.ps1'), [Text.Encoding]::UTF8)
    & ([scriptblock]::Create($nativeCode))
} catch {
    [Windows.MessageBox]::Show($_.Exception.Message, 'RAINY QR Secure', 'OK', 'Error') | Out-Null
} finally {
    if ($acquired) { $guard.ReleaseMutex() }
    if ($guard) { $guard.Dispose() }
}
