# MuseMotion Native Windows Win32 / UI Automation / DPI-Aware Helper
# Receives a single JSON command on STDIN and outputs JSON on STDOUT (no shell interpolation).
param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$win32Code = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class MMWin32 {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion u;
    }
    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    public static void EnablePerMonitorDpiV2() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
    }

    public static void SendMouseFlag(uint flag, uint data = 0) {
        INPUT[] inp = new INPUT[1];
        inp[0].type = 0; // INPUT_MOUSE
        inp[0].u.mi.dwFlags = flag;
        inp[0].u.mi.mouseData = data;
        SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void SendUnicodeChar(char ch) {
        INPUT[] inp = new INPUT[2];
        inp[0].type = 1; inp[0].u.ki.wScan = (ushort)ch; inp[0].u.ki.dwFlags = 0x0004; // KEYEVENTF_UNICODE
        inp[1].type = 1; inp[1].u.ki.wScan = (ushort)ch; inp[1].u.ki.dwFlags = 0x0004 | 0x0002; // KEYUP
        SendInput(2, inp, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void SendVirtualKey(ushort vk, bool keyUp) {
        INPUT[] inp = new INPUT[1];
        inp[0].type = 1;
        inp[0].u.ki.wVk = vk;
        inp[0].u.ki.dwFlags = keyUp ? 0x0002u : 0u;
        SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
    }

    public static List<IntPtr> ListVisibleWindows() {
        var list = new List<IntPtr>();
        EnumWindows((hWnd, lParam) => {
            if (IsWindowVisible(hWnd)) {
                var sb = new StringBuilder(256);
                if (GetWindowText(hWnd, sb, sb.Capacity) > 0) list.Add(hWnd);
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
"@

Add-Type -TypeDefinition $win32Code -Language CSharp
[MMWin32]::EnablePerMonitorDpiV2()

$rawIn = [Console]::In.ReadToEnd()
$req = if ($rawIn) { $rawIn | ConvertFrom-Json } else { @{} }
$action = $req.action

function Get-WinMeta([IntPtr]$hwnd, [IntPtr]$fg) {
    $sb = New-Object System.Text.StringBuilder 512
    [void][MMWin32]::GetWindowText($hwnd, $sb, $sb.Capacity)
    $rect = New-Object MMWin32+RECT
    [void][MMWin32]::GetWindowRect($hwnd, [ref]$rect)
    [uint32]$procId = 0
    [void][MMWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
    $appName = ''
    try { $appName = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch {}
    return @{
        windowId = $hwnd.ToInt64().ToString()
        appName = $appName
        title = $sb.ToString()
        bounds = @{ x = $rect.Left; y = $rect.Top; width = ($rect.Right - $rect.Left); height = ($rect.Bottom - $rect.Top) }
        focused = ($hwnd -eq $fg)
        visible = $true
    }
}

$out = @{ ok = $true }
switch ($action) {
    'get_screen_info' {
        $mons = @()
        $idx = 1
        foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
            $mons += @{
                id = "display-$idx"
                x = $s.Bounds.X; y = $s.Bounds.Y
                width = $s.Bounds.Width; height = $s.Bounds.Height
                scaleFactor = 1.0
                primary = $s.Primary
            }
            $idx++
        }
        $vb = [System.Windows.Forms.SystemInformation]::VirtualScreen
        $out = @{ monitors = $mons; virtualBounds = @{ x = $vb.X; y = $vb.Y; width = $vb.Width; height = $vb.Height } }
    }
    'list_windows' {
        $fg = [MMWin32]::GetForegroundWindow()
        $wins = @()
        foreach ($h in [MMWin32]::ListVisibleWindows()) {
            $wins += (Get-WinMeta $h $fg)
        }
        $out = @{ windows = $wins }
    }
    'get_active_window' {
        $fg = [MMWin32]::GetForegroundWindow()
        $out = @{ window = (Get-WinMeta $fg $fg) }
    }
    'focus_window' {
        $hwnd = [IntPtr]([int64]$req.windowId)
        [void][MMWin32]::SetForegroundWindow($hwnd)
        $out = @{ window = (Get-WinMeta $hwnd $hwnd) }
    }
    'get_cursor_position' {
        $pt = New-Object MMWin32+POINT
        [void][MMWin32]::GetCursorPos([ref]$pt)
        $out = @{ x = $pt.X; y = $pt.Y }
    }
    'set_cursor_position' {
        [void][MMWin32]::SetCursorPos([int]$req.x, [int]$req.y)
        $out = @{ x = [int]$req.x; y = [int]$req.y }
    }
    'mouse_down' {
        $flag = if ($req.button -eq 'right') { 0x0008 } elseif ($req.button -eq 'middle') { 0x0020 } else { 0x0002 }
        [MMWin32]::SendMouseFlag($flag, 0)
    }
    'mouse_up' {
        $flag = if ($req.button -eq 'right') { 0x0010 } elseif ($req.button -eq 'middle') { 0x0040 } else { 0x0004 }
        [MMWin32]::SendMouseFlag($flag, 0)
    }
    'scroll' {
        [MMWin32]::SendMouseFlag(0x0800, [uint32]([int](-1 * [int]$req.deltaY)))
    }
    'type_text' {
        foreach ($ch in ([string]$req.text).ToCharArray()) {
            [MMWin32]::SendUnicodeChar($ch)
        }
    }
    'capture_region' {
        $w = [Math]::Max(4, [int]$req.width)
        $h = [Math]::Max(4, [int]$req.height)
        $bmp = New-Object System.Drawing.Bitmap($w, $h)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen([int]$req.x, [int]$req.y, 0, 0, $bmp.Size)
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $bytes = $ms.ToArray()
        $sha = [System.BitConverter]::ToString(([System.Security.Cryptography.SHA256]::Create()).ComputeHash($bytes)).Replace('-', '').ToLower().Substring(0, 16)
        $g.Dispose(); $bmp.Dispose(); $ms.Dispose()
        $out = @{
            width = $w; height = $h; originX = [int]$req.x; originY = [int]$req.y; scaleFactor = 1.0
            hash = $sha; mimeType = 'image/png'
            base64 = if ($req.includeBase64) { [Convert]::ToBase64String($bytes) } else { $null }
        }
    }
    'inspect_ui' {
        $fg = [MMWin32]::GetForegroundWindow()
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($fg)
        $nodes = @()
        if ($root) {
            $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
            $child = $walker.GetFirstChild($root)
            $count = 0
            while ($child -and $count -lt 100) {
                $r = $child.Current.BoundingRectangle
                $nodes += @{
                    name = $child.Current.Name
                    role = $child.Current.ControlType.ProgrammaticName
                    automationId = $child.Current.AutomationId
                    enabled = $child.Current.IsEnabled
                    visible = -not $child.Current.IsOffscreen
                    bounds = @{ x = [int]$r.X; y = [int]$r.Y; width = [int]$r.Width; height = [int]$r.Height }
                }
                $child = $walker.GetNextSibling($child)
                $count++
            }
        }
        $out = @{ elements = $nodes }
    }
}

$out | ConvertTo-Json -Depth 6 -Compress
