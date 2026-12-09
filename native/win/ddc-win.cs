using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Management;

namespace DdcWin
{
    internal static class Program
    {
        private const int MONITORINFOF_PRIMARY = 0x00000001;
        private const int CCHDEVICENAME = 32;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct PHYSICAL_MONITOR
        {
            public IntPtr hPhysicalMonitor;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string szPhysicalMonitorDescription;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int left;
            public int top;
            public int right;
            public int bottom;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct MONITORINFOEX
        {
            public uint cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = CCHDEVICENAME)]
            public string szDevice;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct DISPLAY_DEVICE
        {
            public uint cb;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string DeviceName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceString;
            public uint StateFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceID;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceKey;
        }

        private delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);

        [DllImport("user32.dll")]
        private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX lpmi);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, out uint pdwNumberOfPhysicalMonitors);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, uint dwPhysicalMonitorArraySize, [Out] PHYSICAL_MONITOR[] pPhysicalMonitorArray);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool DestroyPhysicalMonitors(uint dwPhysicalMonitorArraySize, PHYSICAL_MONITOR[] pPhysicalMonitorArray);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool GetVCPFeatureAndVCPFeatureReply(
            IntPtr hMonitor,
            byte bVCPCode,
            out uint pvct,
            out uint pdwCurrentValue,
            out uint pdwMaximumValue);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool SetVCPFeature(IntPtr hMonitor, byte bVCPCode, uint dwNewValue);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool GetCapabilitiesStringLength(IntPtr hMonitor, out uint pdwCapabilitiesStringLengthInCharacters);

        [DllImport("dxva2.dll", SetLastError = true)]
        private static extern bool CapabilitiesRequestAndCapabilitiesReply(
            IntPtr hMonitor,
            [Out] byte[] pszASCIICapabilitiesString,
            uint dwCapabilitiesStringLengthInCharacters);

        private sealed class MonitorEntry
        {
            public int Index;
            public string Id;
            public string Name;
            public string DeviceName;
            public bool IsPrimary;
            public IntPtr HMonitor;
            public PHYSICAL_MONITOR Physical;
            public PHYSICAL_MONITOR[] AllGroup;
        }

        private static int Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            if (args.Length == 0)
            {
                Console.Error.WriteLine("Usage: ddc-win <list|get|set>");
                return 1;
            }

            string cmd = args[0].ToLowerInvariant();
            try
            {
                if (cmd == "list")
                {
                    return HandleList();
                }
                if (cmd == "get")
                {
                    if (args.Length < 3)
                    {
                        Console.WriteLine("{\"ok\":false,\"error\":\"Usage: get <index> <vcpHex>\"}");
                        return 1;
                    }
                    int idx = int.Parse(args[1], CultureInfo.InvariantCulture);
                    byte vcp = (byte)ParseHex(args[2]);
                    return HandleGet(idx, vcp);
                }
                if (cmd == "set")
                {
                    if (args.Length < 4)
                    {
                        Console.WriteLine("{\"ok\":false,\"error\":\"Usage: set <index> <vcpHex> <valueHex>\"}");
                        return 1;
                    }
                    int idx = int.Parse(args[1], CultureInfo.InvariantCulture);
                    byte vcp = (byte)ParseHex(args[2]);
                    uint val = ParseHex(args[3]);
                    int retries = args.Length >= 5 ? Math.Max(1, int.Parse(args[4], CultureInfo.InvariantCulture)) : 3;
                    int delayMs = args.Length >= 6 ? Math.Max(20, int.Parse(args[5], CultureInfo.InvariantCulture)) : 120;
                    return HandleSet(idx, vcp, val, retries, delayMs);
                }
                if (cmd == "brightness-list")
                {
                    return HandleBrightnessList();
                }
                if (cmd == "brightness-set")
                {
                    if (args.Length < 3)
                    {
                        Console.WriteLine("{\"ok\":false,\"error\":\"Usage: brightness-set <displayId> <percent>\"}");
                        return 1;
                    }
                    return HandleBrightnessSet(args[1], int.Parse(args[2], CultureInfo.InvariantCulture));
                }

                Console.WriteLine("{\"ok\":false,\"error\":\"Unknown command\"}");
                return 1;
            }
            catch (Exception ex)
            {
                Console.WriteLine("{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}");
                return 1;
            }
        }

        private static int HandleBrightnessList()
        {
            var results = new List<string>();
            var builtInNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            using (var connectionSearcher = new ManagementObjectSearcher(
                @"root\WMI",
                "SELECT InstanceName,VideoOutputTechnology FROM WmiMonitorConnectionParams"))
            using (var connections = connectionSearcher.Get())
            {
                foreach (ManagementObject connection in connections)
                {
                    uint technology = Convert.ToUInt32(connection["VideoOutputTechnology"], CultureInfo.InvariantCulture);
                    if (technology == 0x80000000)
                    {
                        string name = Convert.ToString(connection["InstanceName"], CultureInfo.InvariantCulture) ?? string.Empty;
                        if (!string.IsNullOrEmpty(name)) builtInNames.Add(name);
                    }
                }
            }

            using (var searcher = new ManagementObjectSearcher(@"root\WMI", "SELECT InstanceName,CurrentBrightness FROM WmiMonitorBrightness"))
            using (var monitors = searcher.Get())
            {
                foreach (ManagementObject monitor in monitors)
                {
                    string instanceName = Convert.ToString(monitor["InstanceName"], CultureInfo.InvariantCulture) ?? string.Empty;
                    if (string.IsNullOrEmpty(instanceName) || !builtInNames.Contains(instanceName)) continue;
                    int current = Convert.ToInt32(monitor["CurrentBrightness"], CultureInfo.InvariantCulture);
                    string id = "win-panel:" + Convert.ToBase64String(Encoding.UTF8.GetBytes(instanceName));
                    results.Add(
                        "{\"id\":\"" + EscapeJson(id) + "\",\"name\":\"Built-in Display\",\"current\":" +
                        current.ToString(CultureInfo.InvariantCulture) + ",\"max\":100}"
                    );
                }
            }
            Console.WriteLine("[" + string.Join(",", results.ToArray()) + "]");
            return 0;
        }

        private static int HandleBrightnessSet(string displayId, int percent)
        {
            const string prefix = "win-panel:";
            if (!displayId.StartsWith(prefix, StringComparison.Ordinal) || percent < 0 || percent > 100)
            {
                Console.WriteLine("{\"ok\":false,\"error\":\"Invalid display or brightness value\"}");
                return 1;
            }

            string instanceName;
            try
            {
                instanceName = Encoding.UTF8.GetString(Convert.FromBase64String(displayId.Substring(prefix.Length)));
            }
            catch
            {
                Console.WriteLine("{\"ok\":false,\"error\":\"Invalid display identifier\"}");
                return 1;
            }

            using (var searcher = new ManagementObjectSearcher(@"root\WMI", "SELECT InstanceName FROM WmiMonitorBrightnessMethods"))
            using (var methods = searcher.Get())
            {
                foreach (ManagementObject monitor in methods)
                {
                    string candidate = Convert.ToString(monitor["InstanceName"], CultureInfo.InvariantCulture) ?? string.Empty;
                    if (!string.Equals(candidate, instanceName, StringComparison.OrdinalIgnoreCase)) continue;

                    using (ManagementBaseObject input = monitor.GetMethodParameters("WmiSetBrightness"))
                    {
                        input["Timeout"] = 1;
                        input["Brightness"] = (byte)percent;
                        using (ManagementBaseObject output = monitor.InvokeMethod("WmiSetBrightness", input, null))
                        {
                            uint returnValue = Convert.ToUInt32(output["ReturnValue"], CultureInfo.InvariantCulture);
                            if (returnValue == 0)
                            {
                                Console.WriteLine("{\"ok\":true,\"name\":\"Built-in Display\"}");
                                return 0;
                            }
                            Console.WriteLine("{\"ok\":false,\"error\":\"WMI brightness API returned " + returnValue.ToString(CultureInfo.InvariantCulture) + "\"}");
                            return 1;
                        }
                    }
                }
            }

            Console.WriteLine("{\"ok\":false,\"error\":\"Built-in display is no longer available\"}");
            return 1;
        }

        private static uint ParseHex(string raw)
        {
            string s = raw.Trim();
            if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            {
                s = s.Substring(2);
                return uint.Parse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            }
            uint decVal;
            if (uint.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out decVal))
            {
                return decVal;
            }
            return uint.Parse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        }

        private static List<MonitorEntry> EnumerateMonitors(out List<PHYSICAL_MONITOR[]> handleGroups)
        {
            var results = new List<MonitorEntry>();
            var groups = new List<PHYSICAL_MONITOR[]>();
            int runningIndex = 0;

            EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate (IntPtr hMon, IntPtr hdc, ref RECT rect, IntPtr data)
            {
                MONITORINFOEX mi = new MONITORINFOEX();
                mi.cbSize = (uint)Marshal.SizeOf(typeof(MONITORINFOEX));
                GetMonitorInfo(hMon, ref mi);

                string deviceName = mi.szDevice ?? ("DISPLAY" + runningIndex);
                bool isPrimary = (mi.dwFlags & MONITORINFOF_PRIMARY) != 0;

                string friendlyFromEdid = ResolveDisplayString(deviceName);

                uint count = 0;
                if (GetNumberOfPhysicalMonitorsFromHMONITOR(hMon, out count) && count > 0)
                {
                    PHYSICAL_MONITOR[] arr = new PHYSICAL_MONITOR[count];
                    if (GetPhysicalMonitorsFromHMONITOR(hMon, count, arr))
                    {
                        groups.Add(arr);
                        for (uint i = 0; i < count; i++)
                        {
                            string desc = (arr[i].szPhysicalMonitorDescription ?? string.Empty).Trim();
                            string name = !string.IsNullOrEmpty(friendlyFromEdid) && !friendlyFromEdid.Equals("Generic PnP Monitor", StringComparison.OrdinalIgnoreCase)
                                ? friendlyFromEdid
                                : (!string.IsNullOrEmpty(desc) ? desc : ("Monitor " + (runningIndex + 1)));

                            string id = "win-" + runningIndex + "-" + SanitizeId(deviceName);
                            results.Add(new MonitorEntry
                            {
                                Index = runningIndex,
                                Id = id,
                                Name = name,
                                DeviceName = deviceName,
                                IsPrimary = isPrimary,
                                HMonitor = hMon,
                                Physical = arr[i],
                                AllGroup = arr
                            });
                            runningIndex++;
                        }
                    }
                }
                return true;
            }, IntPtr.Zero);

            handleGroups = groups;
            return results;
        }

        private static string ResolveDisplayString(string deviceName)
        {
            try
            {
                DISPLAY_DEVICE dd = new DISPLAY_DEVICE();
                dd.cb = (uint)Marshal.SizeOf(typeof(DISPLAY_DEVICE));
                if (EnumDisplayDevices(deviceName, 0, ref dd, 0))
                {
                    if (!string.IsNullOrWhiteSpace(dd.DeviceString))
                    {
                        return dd.DeviceString.Trim();
                    }
                }
            }
            catch
            {
            }
            return string.Empty;
        }

        private static string SanitizeId(string input)
        {
            var sb = new StringBuilder();
            foreach (char c in input)
            {
                if (char.IsLetterOrDigit(c) || c == '-' || c == '_')
                {
                    sb.Append(c);
                }
            }
            return sb.Length > 0 ? sb.ToString() : "display";
        }

        private static void CleanupGroups(List<PHYSICAL_MONITOR[]> groups)
        {
            foreach (var arr in groups)
            {
                if (arr != null && arr.Length > 0)
                {
                    try
                    {
                        DestroyPhysicalMonitors((uint)arr.Length, arr);
                    }
                    catch
                    {
                    }
                }
            }
        }

        private static int HandleList()
        {
            List<PHYSICAL_MONITOR[]> groups;
            var monitors = EnumerateMonitors(out groups);
            try
            {
                var sb = new StringBuilder();
                sb.Append("[");
                for (int i = 0; i < monitors.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var m = monitors[i];
                    IntPtr hPhys = m.Physical.hPhysicalMonitor;

                    uint vct;
                    uint current = 0;
                    uint max = 0;
                    bool gotCurrent = GetVCPFeatureAndVCPFeatureReply(hPhys, 0x60, out vct, out current, out max);
                    if (gotCurrent)
                    {
                        // Mask to low byte for standard MCCS input value unless vendor uses high byte
                        if (current > 0xFF && (current & 0xFF00) == 0xFF00)
                        {
                            current &= 0xFF;
                        }
                    }

                    string caps = ReadCapabilities(hPhys);
                    List<uint> supported = ParseVcp60Inputs(caps);
                    bool ddcSupported = gotCurrent || !string.IsNullOrEmpty(caps);

                    sb.Append("{");
                    sb.Append("\"index\":").Append(m.Index).Append(",");
                    sb.Append("\"id\":\"").Append(EscapeJson(m.Id)).Append("\",");
                    sb.Append("\"name\":\"").Append(EscapeJson(m.Name)).Append("\",");
                    sb.Append("\"deviceName\":\"").Append(EscapeJson(m.DeviceName)).Append("\",");
                    sb.Append("\"isPrimary\":").Append(m.IsPrimary ? "true" : "false").Append(",");
                    sb.Append("\"ddcSupported\":").Append(ddcSupported ? "true" : "false").Append(",");
                    sb.Append("\"currentInput\":").Append(gotCurrent ? current.ToString(CultureInfo.InvariantCulture) : "null").Append(",");
                    sb.Append("\"capabilities\":\"").Append(EscapeJson(caps)).Append("\",");
                    sb.Append("\"supportedInputs\":[");
                    for (int k = 0; k < supported.Count; k++)
                    {
                        if (k > 0) sb.Append(",");
                        sb.Append(supported[k].ToString(CultureInfo.InvariantCulture));
                    }
                    sb.Append("]}");
                }
                sb.Append("]");
                Console.WriteLine(sb.ToString());
                return 0;
            }
            finally
            {
                CleanupGroups(groups);
            }
        }

        private static int HandleGet(int index, byte vcp)
        {
            List<PHYSICAL_MONITOR[]> groups;
            var monitors = EnumerateMonitors(out groups);
            try
            {
                if (index < 0 || index >= monitors.Count)
                {
                    Console.WriteLine("{\"ok\":false,\"error\":\"Monitor index out of range\"}");
                    return 1;
                }

                uint vct, current, max;
                bool ok = GetVCPFeatureAndVCPFeatureReply(monitors[index].Physical.hPhysicalMonitor, vcp, out vct, out current, out max);
                if (!ok)
                {
                    int err = Marshal.GetLastWin32Error();
                    Console.WriteLine("{\"ok\":false,\"error\":\"GetVCPFeature failed (Win32 " + err + ")\"}");
                    return 1;
                }
                Console.WriteLine("{\"ok\":true,\"current\":" + current + ",\"max\":" + max + "}");
                return 0;
            }
            finally
            {
                CleanupGroups(groups);
            }
        }

        private static int HandleSet(int index, byte vcp, uint value, int retries, int delayMs)
        {
            List<PHYSICAL_MONITOR[]> groups;
            var monitors = EnumerateMonitors(out groups);
            try
            {
                if (index < 0 || index >= monitors.Count)
                {
                    Console.WriteLine("{\"ok\":false,\"error\":\"Monitor index out of range\"}");
                    return 1;
                }

                IntPtr hPhys = monitors[index].Physical.hPhysicalMonitor;
                int lastErr = 0;
                for (int attempt = 0; attempt < retries; attempt++)
                {
                    if (SetVCPFeature(hPhys, vcp, value))
                    {
                        Console.WriteLine("{\"ok\":true}");
                        return 0;
                    }
                    lastErr = Marshal.GetLastWin32Error();
                    if (attempt < retries - 1)
                    {
                        Thread.Sleep(delayMs);
                    }
                }

                Console.WriteLine("{\"ok\":false,\"error\":\"SetVCPFeature failed (Win32 " + lastErr + ")\"}");
                return 1;
            }
            finally
            {
                CleanupGroups(groups);
            }
        }

        private static string ReadCapabilities(IntPtr hPhys)
        {
            uint len = 0;
            if (!GetCapabilitiesStringLength(hPhys, out len) || len == 0 || len > 16384)
            {
                return string.Empty;
            }
            byte[] buffer = new byte[len];
            if (!CapabilitiesRequestAndCapabilitiesReply(hPhys, buffer, len))
            {
                return string.Empty;
            }
            int actualLen = Array.IndexOf(buffer, (byte)0);
            if (actualLen < 0) actualLen = buffer.Length;
            return Encoding.ASCII.GetString(buffer, 0, actualLen).Trim();
        }

        private static List<uint> ParseVcp60Inputs(string caps)
        {
            var result = new List<uint>();
            if (string.IsNullOrEmpty(caps)) return result;

            int vcpIdx = caps.IndexOf("vcp(", StringComparison.OrdinalIgnoreCase);
            if (vcpIdx < 0) return result;

            int i = vcpIdx + 4;
            int depth = 1;
            int n = caps.Length;

            while (i < n && depth > 0)
            {
                while (i < n && char.IsWhiteSpace(caps[i])) i++;
                if (i >= n) break;

                if (caps[i] == ')')
                {
                    depth--;
                    i++;
                    continue;
                }

                int tokenStart = i;
                while (i < n && !char.IsWhiteSpace(caps[i]) && caps[i] != '(' && caps[i] != ')') i++;
                string token = caps.Substring(tokenStart, i - tokenStart);

                if (i < n && caps[i] == '(')
                {
                    i++;
                    int innerStart = i;
                    int innerDepth = 1;
                    while (i < n && innerDepth > 0)
                    {
                        if (caps[i] == '(') innerDepth++;
                        else if (caps[i] == ')') innerDepth--;
                        i++;
                    }
                    if (token.Equals("60", StringComparison.OrdinalIgnoreCase))
                    {
                        string inner = caps.Substring(innerStart, Math.Max(0, i - innerStart - 1));
                        string[] parts = inner.Split(new[] { ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                        foreach (string part in parts)
                        {
                            uint val;
                            if (uint.TryParse(part, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out val))
                            {
                                if (!result.Contains(val)) result.Add(val);
                            }
                        }
                        break;
                    }
                }
            }

            return result;
        }

        private static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            var sb = new StringBuilder(s.Length);
            foreach (char c in s)
            {
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32)
                        {
                            sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        }
                        else
                        {
                            sb.Append(c);
                        }
                        break;
                }
            }
            return sb.ToString();
        }
    }
}
