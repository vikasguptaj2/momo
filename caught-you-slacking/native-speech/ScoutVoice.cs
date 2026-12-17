// Runs once per speech request. All user content travels over anonymous pipes.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Runtime.InteropServices;
using System.Threading;

internal static class ScoutVoice {
    [DllImport("shell32.dll")]
    static extern int SHQueryUserNotificationState(out int state);

    static int Main(string[] args) {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        try {
            switch (args[0]) {
                case "presence":
                    var watchdog = new Thread(() => { Console.ReadLine(); Environment.Exit(0); });
                    watchdog.IsBackground = true;
                    watchdog.Start();
                    bool? last = null;
                    // Windows notification state only. No foreground app, title or screen access.
                    while (true) {
                        int state;
                        bool hidden = SHQueryUserNotificationState(out state) == 0 && (state == 3 || state == 4 || state == 7);
                        if (hidden != last) {
                            Console.WriteLine(hidden ? "hide" : "show");
                            Console.Out.Flush();
                            last = hidden;
                        }
                        Thread.Sleep(2200);
                    }
                case "voices":
                    using (var synth = new SpeechSynthesizer()) {
                        foreach (var voice in synth.GetInstalledVoices().Where(v => v.Enabled))
                            Console.WriteLine(voice.VoiceInfo.Name);
                    }
                    return 0;
                case "speak":
                    using (var synth = new SpeechSynthesizer()) {
                        var voice = Console.ReadLine();
                        if (!String.IsNullOrEmpty(voice)) synth.SelectVoice(voice);
                        synth.Rate = Int32.Parse(Console.ReadLine());
                        synth.Volume = Int32.Parse(Console.ReadLine());
                        synth.Speak(Console.In.ReadToEnd());
                    }
                    return 0;
                case "listen":
                    var recognizer = SpeechRecognitionEngine.InstalledRecognizers()
                        .FirstOrDefault(r => r.Culture.TwoLetterISOLanguageName == "en");
                    if (recognizer == null) return 3;
                    using (var audio = new MemoryStream())
                    using (var engine = new SpeechRecognitionEngine(recognizer)) {
                        Console.OpenStandardInput().CopyTo(audio);
                        if (audio.Length > 640000 || audio.Length < 2) return 4;
                        audio.Position = 0;
                        engine.SetInputToAudioStream(audio, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
                        engine.LoadGrammar(new DictationGrammar());
                        var result = engine.Recognize(TimeSpan.FromSeconds(6));
                        if (result != null) Console.Write(result.Text);
                    }
                    return 0;
                default: return 1;
            }
        } catch (Exception) { return 2; }
    }
}
