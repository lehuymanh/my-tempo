Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class N {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct SI { public int cb; public string a, b, c; public int x, y, w, h, cx, cy, fill, flags; public short show; public short r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] public struct PI { public IntPtr p, t; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; }
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr a, IntPtr b, bool inh, int fl, IntPtr env, string dir, ref SI si, out PI pi);
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32")] public static extern int GetWindowLongW(IntPtr h, int i);
  [DllImport("user32")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("shell32")] public static extern int SHQueryUserNotificationState(out int s);
  public delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32")] public static extern bool EnumWindows(CB cb, IntPtr l);
  public static string T(IntPtr h) { var s = new StringBuilder(300); GetWindowTextW(h, s, 300); return s.ToString(); }
  public static string C(IntPtr h) { var s = new StringBuilder(300); GetClassNameW(h, s, 300); return s.ToString(); }
  public static IntPtr Find(string part) { IntPtr k = IntPtr.Zero; EnumWindows((h, l) => { if (IsWindowVisible(h) && T(h).Contains(part)) { k = h; return false; } return true; }, IntPtr.Zero); return k; }
  public static string Consoles() { var o = new List<string>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) { var c = C(h); if (c == "ConsoleWindowClass" || c.StartsWith("CASCADIA")) { R r; GetWindowRect(h, out r); o.Add(((long)h) + ":" + c + ":" + T(h) + ":" + (r.r - r.l) + "x" + (r.b - r.t) + (IsIconic(h) ? ":thu" : "")); } } return true; }, IntPtr.Zero); return string.Join("|", o.ToArray()); }
  public static int Run(string cmd, int show) { var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); if (show >= 0) { si.flags = 1; si.show = (short)show; } PI pi; if (!CreateProcessW(null, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) throw new Exception("CreateProcess " + Marshal.GetLastWin32Error()); return pi.pid; }
}
'@
function Ms { [DateTimeOffset]::Now.ToUnixTimeMilliseconds() }
