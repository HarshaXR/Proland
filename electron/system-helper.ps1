# Long-lived helper for the Electron main process. Prints one JSON object per line:
#   {"t":"media", ...}   what Windows' media session (the volume flyout's player) is playing
#   {"t":"art", ...}     cover art for the current track, only when it changes
#   {"t":"agents", ...}  AI coding agents that are running, and whether they're busy
# Reads commands from stdin, one per line: toggle | next | prev | seek <ms>
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$type) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { return $null }
  return $task.Result
}

[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$manager = Await ($managerType::RequestAsync()) $managerType

function Emit($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush() }
function EpochMs([DateTimeOffset]$d) { return [int64]$d.ToUnixTimeMilliseconds() }

$lastMedia = ''
$lastArtKey = ''

# PowerShell sees the WinRT stream as a bare COM object, which its overload resolution won't pass
# to AsStreamForRead; calling the method through reflection converts it.
$asStreamForRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [Type[]]@([Windows.Storage.Streams.IInputStream]))

function Read-Art($props) {
  if ($null -eq $props.Thumbnail) { return $null }
  $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  if ($null -eq $stream) { return $null }
  # The COM-wrapped stream has no Dispose of its own; disposing the .NET stream over it closes it.
  $net = $asStreamForRead.Invoke($null, @($stream))
  try {
    $mem = New-Object System.IO.MemoryStream
    $net.CopyTo($mem)
    $bytes = $mem.ToArray()
  } finally { $net.Dispose() }
  if ($bytes.Length -eq 0) { return $null }
  # The content type often comes back empty: tell JPEG and PNG apart by their first bytes.
  $type = if ($bytes[0] -eq 0x89) { 'image/png' } elseif ($bytes[0] -eq 0xFF) { 'image/jpeg' } else { 'image/png' }
  return "data:$type;base64," + [Convert]::ToBase64String($bytes)
}

function Poll-Media {
  $session = if ($manager) { $manager.GetCurrentSession() } else { $null }
  if ($null -eq $session) {
    $out = @{ t = 'media'; active = $false }
  } else {
    $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $info = $session.GetPlaybackInfo()
    $timeline = $session.GetTimelineProperties()
    $status = [int]$info.PlaybackStatus  # 4 playing, 5 paused, 3 stopped
    $out = @{
      t        = 'media'
      active   = ($null -ne $props) -and [bool]$props.Title
      app      = $session.SourceAppUserModelId
      title    = if ($props) { $props.Title } else { '' }
      artist   = if ($props) { if ($props.Artist) { $props.Artist } else { $props.AlbumArtist } } else { '' }
      album    = if ($props) { $props.AlbumTitle } else { '' }
      playing  = ($status -eq 4)
      position = [int64]$timeline.Position.TotalMilliseconds
      duration = [int64]($timeline.EndTime - $timeline.StartTime).TotalMilliseconds
      updated  = EpochMs $timeline.LastUpdatedTime
      canNext  = [bool]$info.Controls.IsNextEnabled
      canPrev  = [bool]$info.Controls.IsPreviousEnabled
      canSeek  = [bool]$info.Controls.IsPlaybackPositionEnabled
    }
    $artKey = "$($out.app)|$($out.title)|$($out.artist)"
    if ($out.active -and $artKey -ne $script:lastArtKey) {
      # Art is extra: a failure here must never hold back the track itself.
      $art = $null
      try { $art = Read-Art $props } catch {}
      # Some players publish the art a moment after the title: retry until there is some.
      if ($art) { $script:lastArtKey = $artKey }
      Emit @{ t = 'art'; key = $artKey; data = $art }
    }
    $out.artKey = $artKey
    try { Emit-AppIcon $session.SourceAppUserModelId } catch {}
  }
  $json = $out | ConvertTo-Json -Compress
  if ($json -ne $script:lastMedia) { $script:lastMedia = $json; [Console]::Out.WriteLine($json); [Console]::Out.Flush() }
}

function Run-Command([string]$line) {
  $session = if ($manager) { $manager.GetCurrentSession() } else { $null }
  if ($null -eq $session) { return }
  $parts = $line.Trim().Split(' ')
  switch ($parts[0]) {
    'toggle' { [void](Await ($session.TryTogglePlayPauseAsync()) ([bool])) }
    'next' { [void](Await ($session.TrySkipNextAsync()) ([bool])) }
    'prev' { [void](Await ($session.TrySkipPreviousAsync()) ([bool])) }
    'seek' { [void](Await ($session.TryChangePlaybackPositionAsync([int64]$parts[1] * 10000)) ([bool])) }
  }
  Poll-Media
}

# Whether Windows' own volume/brightness pop-up is kept hidden; set by the app.
$suppressFlyouts = $false
$suppressUntil = Get-Date

# --- Agents -------------------------------------------------------------------------------------

$cpuSeen = @{}   # pid -> @{ cpu = seconds; at = DateTime }
$lastAgents = ''

function Agent-Kind($p) {
  $cmd = [string]$p.CommandLine
  $name = $p.Name.ToLower()
  if ($name -eq 'claude.exe') {
    # The desktop app's own processes live in WindowsApps / AnthropicClaude; Claude Code is a separate binary.
    if ($cmd -match 'WindowsApps\\AnthropicPBC|AnthropicClaude\\app-|--type=') { return $null }
    if ($cmd -match 'stream-json') { return @('Claude Code', 'Claude app') }
    return @('Claude Code', 'Terminal')
  }
  if ($name -eq 'codex.exe') { return @('Codex', 'Terminal') }
  if ($name -eq 'cursor-agent.exe') { return @('Cursor Agent', 'Terminal') }
  if ($name -eq 'goose.exe') { return @('Goose', 'Terminal') }
  if ($name -eq 'aider.exe') { return @('Aider', 'Terminal') }
  if ($name -eq 'opencode.exe') { return @('OpenCode', 'Terminal') }
  if ($name -eq 'gemini.exe') { return @('Gemini CLI', 'Terminal') }
  if ($name -eq 'node.exe') {
    if ($cmd -match '@anthropic-ai[\\/]claude-code') { return @('Claude Code', 'Terminal') }
    if ($cmd -match '@openai[\\/]codex') { return @('Codex', 'Terminal') }
    if ($cmd -match '@google[\\/]gemini-cli') { return @('Gemini CLI', 'Terminal') }
    if ($cmd -match 'qwen-code') { return @('Qwen Code', 'Terminal') }
    if ($cmd -match '@github[\\/]copilot') { return @('Copilot CLI', 'Terminal') }
    if ($cmd -match '@sourcegraph[\\/]amp') { return @('Amp', 'Terminal') }
    if ($cmd -match 'opencode') { return @('OpenCode', 'Terminal') }
  }
  if ($name -match '^python' -and $cmd -match '\baider\b') { return @('Aider', 'Terminal') }
  return $null
}

function Poll-Agents {
  $filter = "Name='claude.exe' OR Name='codex.exe' OR Name='cursor-agent.exe' OR Name='goose.exe' OR Name='aider.exe' OR Name='opencode.exe' OR Name='gemini.exe' OR Name='node.exe' OR Name LIKE 'python%'"
  $procs = Get-CimInstance Win32_Process -Filter $filter
  $now = Get-Date
  $agents = @()
  $alive = @{}
  foreach ($p in $procs) {
    $kind = Agent-Kind $p
    if ($null -eq $kind) { continue }
    $id = [int]$p.ProcessId
    $alive[$id] = $true
    $gp = Get-Process -Id $id
    if ($null -eq $gp) { continue }
    $cpu = $gp.TotalProcessorTime.TotalSeconds
    $percent = 0
    if ($cpuSeen.ContainsKey($id)) {
      $dt = ($now - $cpuSeen[$id].at).TotalSeconds
      if ($dt -gt 0) { $percent = [math]::Round(100 * ($cpu - $cpuSeen[$id].cpu) / $dt, 1) }
    }
    $cpuSeen[$id] = @{ cpu = $cpu; at = $now }
    $agents += @{
      pid     = $id
      name    = $kind[0]
      host    = $kind[1]
      cpu     = $percent
      started = if ($gp.StartTime) { [int64]([DateTimeOffset]$gp.StartTime).ToUnixTimeMilliseconds() } else { 0 }
    }
  }
  foreach ($k in @($cpuSeen.Keys)) { if (-not $alive.ContainsKey($k)) { $cpuSeen.Remove($k) } }
  $json = @{ t = 'agents'; list = @($agents | Sort-Object { $_.started }) } | ConvertTo-Json -Compress -Depth 4
  if ($json -ne $script:lastAgents) { $script:lastAgents = $json; [Console]::Out.WriteLine($json); [Console]::Out.Flush() }
}

# --- Cameras --------------------------------------------------------------------------------------

# Windows knows where each camera is mounted: a built-in one sits on a panel of the enclosure
# (front or back); external and virtual cameras have no enclosure location.
function Emit-Cameras {
  [void][Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
  [void][Windows.Devices.Enumeration.DeviceInformationCollection, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
  $found = Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync([Windows.Devices.Enumeration.DeviceClass]::VideoCapture)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
  $list = @()
  foreach ($d in $found) {
    $panel = if ($d.EnclosureLocation) { [string]$d.EnclosureLocation.Panel } else { '' }
    $list += @{ name = $d.Name; builtIn = ($panel -ne '' -and $panel -ne 'Unknown'); panel = $panel }
  }
  [Console]::Out.WriteLine((@{ t = 'cameras'; list = @($list) } | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush()
}
try { Emit-Cameras } catch {}

# --- Volume and brightness ------------------------------------------------------------------------

# The master volume through Core Audio's endpoint volume, opened again every few seconds so a change of
# output device is picked up.
$audioSource = @"
using System;
using System.Runtime.InteropServices;
namespace Proland {
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out int count);
    int SetMasterVolumeLevel(float level, ref Guid context);
    int SetMasterVolumeLevelScalar(float level, ref Guid context);
    int GetMasterVolumeLevel(out float level);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float level, ref Guid context);
    int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
    int GetChannelVolumeLevel(uint channel, out float level);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    int GetVolumeStepInfo(out uint step, out uint count);
    int VolumeStepUp(ref Guid context);
    int VolumeStepDown(ref Guid context);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
  }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  class MMDeviceEnumerator { }

  /// <summary>
  /// Windows 11's volume and brightness pop-up: a XamlExplorerHostIslandWindow hosting a composition
  /// bridge and a XAML source. Kept minimised while Proland shows these changes itself, the way
  /// HideVolumeOSD and the Windhawk mod do; restored when that is turned off.
  /// </summary>
  public static class Flyout {
    delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    static readonly System.Collections.Generic.List<IntPtr> hidden = new System.Collections.Generic.List<IntPtr>();

    static string ClassOf(IntPtr hwnd) {
      var name = new System.Text.StringBuilder(256);
      GetClassName(hwnd, name, name.Capacity);
      return name.ToString();
    }

    /// <summary>Minimises the pop-up if it is showing; returns how many windows it hid.</summary>
    public static int Hide() {
      int count = 0;
      EnumWindows((hwnd, l) => {
        if (ClassOf(hwnd) != "XamlExplorerHostIslandWindow" || !IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;
        var bridge = FindWindowEx(hwnd, IntPtr.Zero, "Windows.UI.Composition.DesktopWindowContentBridge", null);
        if (bridge == IntPtr.Zero || FindWindowEx(bridge, IntPtr.Zero, "DesktopWindowXamlSource", null) == IntPtr.Zero) return true;
        RECT r;
        if (!GetWindowRect(hwnd, out r)) return true;
        int w = r.Right - r.Left, h = r.Bottom - r.Top;
        // Pop-up sized only: never a menu, a panel or anything large that shares the class.
        if (w <= 0 || h <= 0 || w > 900 || h > 320) return true;
        ShowWindow(hwnd, 6); // SW_MINIMIZE
        if (!hidden.Contains(hwnd)) hidden.Add(hwnd);
        count++;
        return true;
      }, IntPtr.Zero);
      return count;
    }

    /// <summary>Gives back what was hidden: restored, then hidden until Windows next shows it.</summary>
    public static void Restore() {
      foreach (var hwnd in hidden) { ShowWindow(hwnd, 9); ShowWindow(hwnd, 0); }
      hidden.Clear();
    }
  }

  /// <summary>
  /// The volume keys, taken before Windows sees them: the volume is stepped here instead, so
  /// Windows never shows its own pop-up and the island shows the change. Off unless enabled.
  /// </summary>
  public static class VolumeKeys {
    delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    static IntPtr hook = IntPtr.Zero;
    static HookProc proc;
    public static volatile bool Enabled;

    public static void Start() {
      if (proc != null) return;
      proc = OnKey;
      var t = new System.Threading.Thread(() => {
        hook = SetWindowsHookEx(13, proc, GetModuleHandle(null), 0); // WH_KEYBOARD_LL
        MSG m;
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
      });
      t.IsBackground = true;
      t.SetApartmentState(System.Threading.ApartmentState.MTA);
      t.Start();
    }

    static IntPtr OnKey(int code, IntPtr wParam, IntPtr lParam) {
      if (code >= 0 && Enabled) {
        int vk = Marshal.ReadInt32(lParam);
        if (vk == 0xAF || vk == 0xAE || vk == 0xAD) {
          int msg = wParam.ToInt32();
          if (msg == 0x100 || msg == 0x104) {
            try { if (vk == 0xAF) Audio.StepUp(); else if (vk == 0xAE) Audio.StepDown(); else Audio.ToggleMute(); } catch { }
          }
          return (IntPtr)1; // handled: Windows never sees the key, so shows no pop-up
        }
      }
      return CallNextHookEx(hook, code, wParam, lParam);
    }
  }

  public static class Keys {
    [DllImport("user32.dll")] static extern short GetKeyState(int vk);
    public static bool CapsLock() { return (GetKeyState(0x14) & 1) == 1; }
  }

  public static class Audio {
    [ThreadStatic] static IAudioEndpointVolume endpoint;
    [ThreadStatic] static DateTime openedAt;

    static IAudioEndpointVolume Endpoint() {
      if (endpoint == null || (DateTime.UtcNow - openedAt).TotalSeconds > 3) {
        var devices = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDevice device;
        Marshal.ThrowExceptionForHR(devices.GetDefaultAudioEndpoint(0, 1, out device));
        var iid = typeof(IAudioEndpointVolume).GUID;
        object found;
        Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out found));
        endpoint = (IAudioEndpointVolume)found;
        openedAt = DateTime.UtcNow;
      }
      return endpoint;
    }

    public static void StepUp() { var g = Guid.Empty; var e = Endpoint(); bool m; e.GetMute(out m); if (m) e.SetMute(false, ref g); e.VolumeStepUp(ref g); }
    public static void StepDown() { var g = Guid.Empty; Endpoint().VolumeStepDown(ref g); }
    public static void ToggleMute() { var g = Guid.Empty; var e = Endpoint(); bool m; e.GetMute(out m); e.SetMute(!m, ref g); }

    /// <summary>"level|muted", level 0 to 100.</summary>
    public static string Read() {
      var e = Endpoint();
      float level;
      bool muted;
      Marshal.ThrowExceptionForHR(e.GetMasterVolumeLevelScalar(out level));
      Marshal.ThrowExceptionForHR(e.GetMute(out muted));
      return ((int)Math.Round(level * 100)).ToString() + "|" + (muted ? "1" : "0");
    }
  }
}
"@
$audioReady = $false
try { Add-Type -TypeDefinition $audioSource -Language CSharp -ErrorAction Stop; $audioReady = $true } catch {}
if ($audioReady) { try { [Proland.VolumeKeys]::Start() } catch {} }

$lastVolume = ''
function Poll-Volume {
  if (-not $script:audioReady) { return }
  $now = [Proland.Audio]::Read()
  if ($now -eq $script:lastVolume) { return }
  $first = $script:lastVolume -eq ''
  $script:lastVolume = $now
  if (-not $first) { $script:suppressUntil = (Get-Date).AddMilliseconds(1500) }
  $parts = $now.Split('|')
  [Console]::Out.WriteLine((@{ t = 'volume'; level = [int]$parts[0]; muted = ($parts[1] -eq '1') } | ConvertTo-Json -Compress)); [Console]::Out.Flush()
}

# The built-in display's brightness: Windows raises an event on every change, so nothing is polled.
$brightnessReady = $false
try {
  Register-CimIndicationEvent -Namespace root/wmi -ClassName WmiMonitorBrightnessEvent -SourceIdentifier ProlandBrightness -ErrorAction Stop | Out-Null
  $brightnessReady = $true
  $start = (Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness
  [Console]::Out.WriteLine((@{ t = 'brightness'; level = [int]$start; initial = $true } | ConvertTo-Json -Compress)); [Console]::Out.Flush()
} catch {}

function Poll-Brightness {
  if (-not $script:brightnessReady) { return }
  $events = @(Get-Event -SourceIdentifier ProlandBrightness -ErrorAction SilentlyContinue)
  if ($events.Count -eq 0) { return }
  $level = [int]$events[-1].SourceEventArgs.NewEvent.Brightness
  $events | Remove-Event
  $script:suppressUntil = (Get-Date).AddMilliseconds(1500)
  [Console]::Out.WriteLine((@{ t = 'brightness'; level = $level } | ConvertTo-Json -Compress)); [Console]::Out.Flush()
}

# --- Caps Lock, Bluetooth, app icons ------------------------------------------------------------

$lastCaps = $null
function Poll-Caps {
  if (-not $script:audioReady) { return }
  $on = [Proland.Keys]::CapsLock()
  if ($on -eq $script:lastCaps) { return }
  $first = $null -eq $script:lastCaps
  $script:lastCaps = $on
  Emit @{ t = 'caps'; on = $on; initial = $first }
}

$btReady = $false
try {
  [void][Windows.Devices.Bluetooth.BluetoothDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
  [void][Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
  [void][Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
  [void][Windows.Devices.Enumeration.DeviceInformationCollection, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
  $btSelectors = @(
    [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromConnectionStatus([Windows.Devices.Bluetooth.BluetoothConnectionStatus]::Connected),
    [Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelectorFromConnectionStatus([Windows.Devices.Bluetooth.BluetoothConnectionStatus]::Connected)
  )
  $btReady = $true
} catch {}
$lastBt = $null
function Poll-Bluetooth {
  if (-not $script:btReady) { return }
  $names = @()
  foreach ($sel in $script:btSelectors) {
    $found = Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($sel)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
    foreach ($d in $found) { if ($d.Name -and $names -notcontains $d.Name) { $names += $d.Name } }
  }
  $key = ($names | Sort-Object) -join '|'
  if ($key -eq $script:lastBt) { return }
  $first = $null -eq $script:lastBt
  $script:lastBt = $key
  Emit @{ t = 'bluetooth'; devices = @($names); initial = $first }
}

# The icon of the app that is playing: its tile logo for packaged and web apps, else the icon of
# its running program.
$iconsDone = @{}
Add-Type -AssemblyName System.Drawing
function Emit-AppIcon([string]$aumid) {
  if (-not $aumid -or $script:iconsDone.ContainsKey($aumid)) { return }
  $script:iconsDone[$aumid] = $true
  $data = $null
  try {
    [void][Windows.ApplicationModel.AppInfo, Windows.ApplicationModel, ContentType = WindowsRuntime]
    $info = [Windows.ApplicationModel.AppInfo]::GetFromAppUserModelId($aumid)
    $ref = $info.DisplayInfo.GetLogo((New-Object Windows.Foundation.Size 64, 64))
    $stream = Await ($ref.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $net = $asStreamForRead.Invoke($null, @($stream))
    $mem = New-Object System.IO.MemoryStream
    $net.CopyTo($mem); $net.Dispose()
    if ($mem.Length -gt 0) { $data = 'data:image/png;base64,' + [Convert]::ToBase64String($mem.ToArray()) }
  } catch {}
  if (-not $data) {
    try {
      $name = ($aumid -split '!')[0] -replace '\.exe$', ''
      $proc = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1
      if ($proc) {
        $bmp = ([System.Drawing.Icon]::ExtractAssociatedIcon($proc.Path)).ToBitmap()
        $mem = New-Object System.IO.MemoryStream
        $bmp.Save($mem, [System.Drawing.Imaging.ImageFormat]::Png)
        $data = 'data:image/png;base64,' + [Convert]::ToBase64String($mem.ToArray())
      }
    } catch {}
  }
  Emit @{ t = 'appicon'; app = $aumid; data = $data }
}

# --- Loop ---------------------------------------------------------------------------------------

# Every 100 ms for volume and brightness, which should feel instant; media every 500 ms and agents
# every 3 s, as before.
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()
$tick = 0
while ($true) {
  while ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { exit 0 }  # the app closed our stdin
    if ($line.StartsWith('suppress ')) {
      $script:suppressFlyouts = $line.EndsWith('1')
      if ($script:audioReady) { [Proland.VolumeKeys]::Enabled = $script:suppressFlyouts }
      if (-not $script:suppressFlyouts -and $script:audioReady) { try { [Proland.Flyout]::Restore() } catch {} }
    } else {
      try { Run-Command $line } catch {}
    }
    $pending = $stdin.ReadLineAsync()
  }
  try { Poll-Volume } catch {}
  try { Poll-Caps } catch {}
  try { Poll-Brightness } catch {}
  # Just after a change, Windows shows its pop-up: catch it as it appears.
  if ($suppressFlyouts -and $audioReady -and (Get-Date) -lt $suppressUntil) { try { [void][Proland.Flyout]::Hide() } catch {} }
  if ($tick % 5 -eq 0) { try { Poll-Media } catch {} }
  if ($tick % 30 -eq 0) { try { Poll-Agents } catch {} }
  if ($tick % 20 -eq 0) { try { Poll-Bluetooth } catch {} }
  $tick++
  Start-Sleep -Milliseconds 100
}
