// Disposable profiler only. Read counters for explicitly supplied PIDs without
// enumerating the machine's applications or inspecting their command lines.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class ProfileMetrics {
    [StructLayout(LayoutKind.Sequential)]
    struct Memory {
        public uint size, pageFaults;
        public UIntPtr peak, workingSet, peakPaged, paged, peakNonPaged, nonPaged,
            pagefile, peakPagefile, privateUsage;
    }

    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr handle,
        out long created, out long exited, out long kernel, out long user);
    [DllImport("psapi.dll")] static extern bool GetProcessMemoryInfo(IntPtr handle, ref Memory memory, uint size);

    static void Main() {
        Console.OutputEncoding = new UTF8Encoding(false);
        var clock = Stopwatch.StartNew();
        string line;
        while ((line = Console.ReadLine()) != null) {
            var result = new StringBuilder();
            result.Append(clock.Elapsed.Ticks); // 100 ns units, same scale as GetProcessTimes
            foreach (var value in line.Split(' ')) {
                int pid;
                if (!int.TryParse(value, out pid) || pid <= 0) continue;
                IntPtr handle = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
                if (handle == IntPtr.Zero) continue;
                try {
                    long created, exited, kernel, user;
                    if (!GetProcessTimes(handle, out created, out exited, out kernel, out user) || exited != 0) continue;
                    var mem = new Memory { size = (uint)Marshal.SizeOf(typeof(Memory)) };
                    result.Append(' ').Append(pid).Append(',').Append(created).Append(',').Append(kernel + user);
                    if (GetProcessMemoryInfo(handle, ref mem, mem.size)) {
                        result.Append(',').Append(mem.workingSet.ToUInt64()).Append(',').Append(mem.privateUsage.ToUInt64());
                    }
                } finally { CloseHandle(handle); }
            }
            Console.WriteLine(result);
        }
    }
}
