param([string]$Out = "D:\workplace\tide-launcher\screen.png", [int]$WaitSec = 8)

$ErrorActionPreference = 'Continue'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:TIDE_DATA_DIR = 'D:\workplace\tide-launcher\.devdata'
Remove-Item Env:TIDE_CAPTURE -ErrorAction SilentlyContinue
Remove-Item Env:TIDE_EVAL -ErrorAction SilentlyContinue

Get-Process electron -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500

$exe = "D:\workplace\tide-launcher\node_modules\electron\dist\electron.exe"
$proc = Start-Process -FilePath $exe -ArgumentList "." -WorkingDirectory "D:\workplace\tide-launcher" -PassThru
Start-Sleep -Seconds $WaitSec

# 激活窗口
$shell = New-Object -ComObject WScript.Shell
try { [void]$shell.AppActivate($proc.Id) } catch {}
Start-Sleep -Milliseconds 800

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$p = Get-Process -Id $proc.Id -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne 0) {
  [Win32]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
  [Win32]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
}
Start-Sleep -Milliseconds 700

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output "saved $Out pid=$($proc.Id) hwnd=$($p.MainWindowHandle)"

Get-Process electron -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
