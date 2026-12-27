export type NativePickKind = "folder" | "file"

// Vista-style "Select Folder" dialog (IFileOpenDialog with FOS_PICKFOLDERS); Windows PowerShell 5.1 only ships the
// old tree control in FolderBrowserDialog, so the COM dialog is driven through a small inline C# type.
const FOLDER_SCRIPT = `
$ErrorActionPreference = 'Stop'
$source = @'
using System;
using System.Runtime.InteropServices;

namespace OpenBuddyPicker {
  public static class FolderDialog {
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialog {}

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog {
      [PreserveSig] int Show(IntPtr parent);
      [PreserveSig] int SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
      [PreserveSig] int SetFileTypeIndex(uint iFileType);
      [PreserveSig] int GetFileTypeIndex(out uint piFileType);
      [PreserveSig] int Advise(IntPtr pfde, out uint pdwCookie);
      [PreserveSig] int Unadvise(uint dwCookie);
      [PreserveSig] int SetOptions(uint fos);
      [PreserveSig] int GetOptions(out uint pfos);
      [PreserveSig] int SetDefaultFolder(IShellItem psi);
      [PreserveSig] int SetFolder(IShellItem psi);
      [PreserveSig] int GetFolder(out IShellItem ppsi);
      [PreserveSig] int GetCurrentSelection(out IShellItem ppsi);
      [PreserveSig] int SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
      [PreserveSig] int GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
      [PreserveSig] int SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
      [PreserveSig] int SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
      [PreserveSig] int SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
      [PreserveSig] int GetResult(out IShellItem ppsi);
      [PreserveSig] int AddPlace(IShellItem psi, int fdap);
      [PreserveSig] int SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
      [PreserveSig] int Close(int hr);
      [PreserveSig] int SetClientGuid(ref Guid guid);
      [PreserveSig] int ClearClientData();
      [PreserveSig] int SetFilter(IntPtr pFilter);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem {
      [PreserveSig] int BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
      [PreserveSig] int GetParent(out IShellItem ppsi);
      [PreserveSig] int GetDisplayName(uint sigdnName, out IntPtr ppszName);
      [PreserveSig] int GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
      [PreserveSig] int Compare(IShellItem psi, uint hint, out int piOrder);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(
      [MarshalAs(UnmanagedType.LPWStr)] string pszPath, IntPtr pbc, ref Guid riid,
      [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetConsoleWindow();

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    public static string Pick(string title, string initial) {
      IFileOpenDialog dialog = (IFileOpenDialog)new FileOpenDialog();
      try {
        uint options;
        dialog.GetOptions(out options);
        dialog.SetOptions(options | 0x20u | 0x40u | 0x800u);
        if (!string.IsNullOrEmpty(title)) dialog.SetTitle(title);
        if (!string.IsNullOrEmpty(initial) && System.IO.Directory.Exists(initial)) {
          try {
            Guid iid = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");
            IShellItem folder;
            SHCreateItemFromParsingName(initial, IntPtr.Zero, ref iid, out folder);
            if (folder != null) dialog.SetFolder(folder);
          } catch {
            // A path the shell will not parse just leaves the dialog at its default folder.
          }
        }
        SetForegroundWindow(GetConsoleWindow());
        int hr = dialog.Show(IntPtr.Zero);
        if (hr != 0) return null;
        IShellItem result;
        dialog.GetResult(out result);
        IntPtr ptr;
        result.GetDisplayName(0x80058000u, out ptr);
        string path = Marshal.PtrToStringUni(ptr);
        Marshal.FreeCoTaskMem(ptr);
        return path;
      } catch (COMException) {
        return null;
      }
    }
  }
}
'@
Add-Type -TypeDefinition $source -Language CSharp
if ($env:OPENBUDDY_PICK_SELFTEST -eq '1') { Write-Output 'selftest-ok'; exit 0 }
$result = [OpenBuddyPicker.FolderDialog]::Pick($env:OPENBUDDY_PICK_TITLE, $env:OPENBUDDY_PICK_START)
if ($null -eq $result) { exit 3 }
Write-Output $result
exit 0
`

// The standard Explorer "Open" file dialog (multi-select) with the same image/PDF filter the inline picker accepts.
const FILE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
if ($env:OPENBUDDY_PICK_SELFTEST -eq '1') { Write-Output 'selftest-ok'; exit 0 }
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = $env:OPENBUDDY_PICK_TITLE
$dialog.Filter = 'Pictures and PDFs|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.avif;*.svg;*.pdf'
$dialog.Multiselect = $true
if ($env:OPENBUDDY_PICK_START -and (Test-Path -LiteralPath $env:OPENBUDDY_PICK_START)) {
  $dialog.InitialDirectory = $env:OPENBUDDY_PICK_START
}
$result = $dialog.ShowDialog()
if ($result -ne [System.Windows.Forms.DialogResult]::OK) { exit 3 }
foreach ($file in $dialog.FileNames) { Write-Output $file }
exit 0
`

// Native Explorer dialogs only make sense on a Windows desktop; tests and OPENBUDDY_TUI_PICKER=1 keep the TUI picker.
export function useNativePicker(platform = process.platform, env: Record<string, string | undefined> = process.env) {
  return platform === "win32" && env.NODE_ENV !== "test" && env.OPENBUDDY_TUI_PICKER !== "1"
}

function pickerFailure(code: number, stderr: string, kind: NativePickKind) {
  const reason = stderr.trim().split(/\r?\n/).pop()
  return new Error(`${kind} dialog failed${reason ? `: ${reason}` : ` (exit ${code})`}`)
}

// Exit 3 is a cancelled dialog; exit 0 prints the chosen folder path on the last stdout line.
export function parsePickerResult(code: number, stdout: string, stderr: string, kind: NativePickKind) {
  if (code === 3) return undefined
  if (code !== 0) throw pickerFailure(code, stderr, kind)
  const line = stdout.trim().split(/\r?\n/).pop()?.trim()
  return line || undefined
}

// The multi-select file dialog prints one chosen path per line; exit 3 is a cancel.
export function parseFilePickerResult(code: number, stdout: string, stderr: string) {
  if (code === 3) return []
  if (code !== 0) throw pickerFailure(code, stderr, "file")
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

async function runDialog(script: string, options: { start?: string; title?: string } = {}) {
  const proc = Bun.spawn(["powershell", "-NoProfile", "-STA", "-Command", script], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      OPENBUDDY_PICK_TITLE: options.title ?? "",
      // SHCreateItemFromParsingName rejects forward slashes, so hand Windows a native path.
      OPENBUDDY_PICK_START: (options.start ?? "").replaceAll("/", "\\"),
    },
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { code, stdout, stderr }
}

/** Opens the native Windows Explorer "Select Folder" dialog and resolves to the chosen path, or undefined when cancelled. */
export async function pickNativePath(
  kind: NativePickKind,
  options: { start?: string; title?: string } = {},
): Promise<string | undefined> {
  if (kind !== "folder") {
    return (await pickNativeFiles(options))[0]
  }
  const result = await runDialog(FOLDER_SCRIPT, {
    start: options.start,
    title: options.title ?? "Attach a folder to the chat",
  })
  return parsePickerResult(result.code, result.stdout, result.stderr, kind)
}

/** Opens the native Windows Explorer multi-select file dialog for pictures/PDFs and resolves to every chosen path. */
export async function pickNativeFiles(options: { start?: string; title?: string } = {}): Promise<string[]> {
  const result = await runDialog(FILE_SCRIPT, {
    start: options.start,
    title: options.title ?? "Choose pictures to attach",
  })
  return parseFilePickerResult(result.code, result.stdout, result.stderr)
}
