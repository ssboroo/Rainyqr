$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
$archive = $env:RAINY_DESKTOP_ARCHIVE
$target = Join-Path $env:LOCALAPPDATA 'Programs\RAINY QR Secure'
$stage = "$target.setup-$([Guid]::NewGuid().ToString('N'))"
$previous = "$target.previous-$([Guid]::NewGuid().ToString('N'))"
try {
    if ([Windows.MessageBox]::Show('Install RAINY QR Secure for this Windows account?', 'RAINY QR Secure Setup', 'OKCancel', 'Question') -ne 'OK') { return }
    $installedLauncher = Join-Path $target 'RainyQR.exe'
    $running = @(Get-Process RainyQR -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $installedLauncher })
    $desktopMutex = [Threading.Mutex]::new($false,'Local\RainyQrSecureDesktop')
    $available = $false
    try { $available = $desktopMutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $available = $true }
    if (-not $available -or $running.Count) { throw 'Close RAINY QR Secure before running setup again.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Directory]::CreateDirectory((Split-Path $target)) | Out-Null
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $stage)
    if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $previous }
    try { Move-Item -LiteralPath $stage -Destination $target } catch {
        if (Test-Path -LiteralPath $previous) { Move-Item -LiteralPath $previous -Destination $target }
        throw
    }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in @([Environment]::GetFolderPath('DesktopDirectory'),[Environment]::GetFolderPath('Programs'))) {
        $shortcut = $shell.CreateShortcut((Join-Path $folder 'RAINY QR Secure.lnk'))
        $shortcut.TargetPath = $installedLauncher
        $shortcut.WorkingDirectory = $target
        $shortcut.IconLocation = (Join-Path $target 'public\brand.ico') + ',0'
        $shortcut.Description = 'RAINY QR Secure FREE DEMO'
        $shortcut.Save()
    }
    $registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RainyQrSecure'
    New-Item -Path $registry -Force | Out-Null
    New-ItemProperty -Path $registry -Name DisplayName -Value 'RAINY QR Secure' -Force | Out-Null
    New-ItemProperty -Path $registry -Name DisplayVersion -Value '1.0.0' -Force | Out-Null
    New-ItemProperty -Path $registry -Name DisplayIcon -Value (Join-Path $target 'public\brand.ico') -Force | Out-Null
    New-ItemProperty -Path $registry -Name InstallLocation -Value $target -Force | Out-Null
    New-ItemProperty -Path $registry -Name UninstallString -Value ('"' + $installedLauncher + '" --uninstall') -Force | Out-Null
    if (Test-Path -LiteralPath $previous) { Remove-Item -LiteralPath $previous -Recurse -Force }
    [Windows.MessageBox]::Show('RAINY QR Secure was installed. Open it from the Start menu or desktop.', 'RAINY QR Secure Setup', 'OK', 'Information') | Out-Null
} catch {
    [Windows.MessageBox]::Show($_.Exception.Message, 'RAINY QR Secure Setup', 'OK', 'Error') | Out-Null
} finally {
    if ($available) { $desktopMutex.ReleaseMutex() }
    if ($desktopMutex) { $desktopMutex.Dispose() }
    if ($archive) { Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue }
}
