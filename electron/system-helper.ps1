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

  public static class Audio {
    static IAudioEndpointVolume endpoint;
    static DateTime openedAt;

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

$lastVolume = ''
function Poll-Volume {
  if (-not $script:audioReady) { return }
  $now = [Proland.Audio]::Read()
  if ($now -eq $script:lastVolume) { return }
  $script:lastVolume = $now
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
  [Console]::Out.WriteLine((@{ t = 'brightness'; level = $level } | ConvertTo-Json -Compress)); [Console]::Out.Flush()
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
    try { Run-Command $line } catch {}
    $pending = $stdin.ReadLineAsync()
  }
  try { Poll-Volume } catch {}
  try { Poll-Brightness } catch {}
  if ($tick % 5 -eq 0) { try { Poll-Media } catch {} }
  if ($tick % 30 -eq 0) { try { Poll-Agents } catch {} }
  $tick++
  Start-Sleep -Milliseconds 100
}
