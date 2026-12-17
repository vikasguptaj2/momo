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
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal static class ScoutVoice {
    const int MaxPcmBytes = 20 * 16000 * 2;

    [DllImport("shell32.dll")]
    static extern int SHQueryUserNotificationState(out int state);

    static RecognizerInfo[] EnglishRecognizers() {
        return SpeechRecognitionEngine.InstalledRecognizers()
            .Where(r => r.Culture.TwoLetterISOLanguageName == "en").ToArray();
    }

    static int ListRecognizers() {
        var entries = EnglishRecognizers().Select(r => new {
            id = r.Id, locale = r.Culture.Name,
            name = String.IsNullOrWhiteSpace(r.Description) ? r.Name : r.Description
        }).ToArray();
        Console.Write(new JavaScriptSerializer().Serialize(entries));
        return 0;
    }

    static int Listen(string id) {
        // Bound allocation even if the caller sends too much. The extra byte
        // distinguishes a full 20 s recording from an oversized stream.
        var bytes = new byte[MaxPcmBytes + 1];
        int count = 0;
        using (var input = Console.OpenStandardInput()) {
            while (count < bytes.Length) {
                int n = input.Read(bytes, count, bytes.Length - count);
                if (n == 0) break;
                count += n;
            }
        }
        if (count == 0 || count > MaxPcmBytes || count % 2 != 0) return 1;

        var recognizer = EnglishRecognizers().FirstOrDefault(r => r.Id == id);
        if (recognizer == null) return 3;
        using (var audio = new MemoryStream(bytes, 0, count, false))
        using (var engine = new SpeechRecognitionEngine(recognizer)) {
            engine.SetInputToAudioStream(audio, new SpeechAudioFormatInfo(
                16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
            engine.LoadGrammar(new DictationGrammar());
            // The input is a finite recording. A pause can end a phrase but
            // only the end of the stream should complete the whole request.
            engine.InitialSilenceTimeout = TimeSpan.Zero;
            engine.BabbleTimeout = TimeSpan.Zero;
            var text = new StringBuilder();
            var finished = new TaskCompletionSource<bool>();
            engine.SpeechRecognized += (sender, e) => {
                string phrase = e.Result.Text.Trim();
                if (phrase.Length == 0) return;
                if (text.Length > 0) text.Append(' ');
                text.Append(phrase);
            };
            engine.RecognizeCompleted += (sender, e) => finished.TrySetResult(
                !e.Cancelled && e.Error == null && e.InputStreamEnded);
            engine.RecognizeAsync(RecognizeMode.Multiple);
            if (!finished.Task.Wait(TimeSpan.FromSeconds(15))) {
                engine.RecognizeAsyncCancel();
                return 4;
            }
            if (!finished.Task.Result) return 2;
            Console.Write(text.ToString());
            return 0;
        }
    }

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
                case "recognizers":
                    return ListRecognizers();
                case "listen":
                    if (args.Length != 2) return 3;
                    // Covers stalled input and native initialization/disposal too.
                    using (var timeout = new Timer(_ => Environment.Exit(4), null, 18000, Timeout.Infinite))
                        return Listen(args[1]);
                default: return 1;
            }
        } catch (Exception) { return 2; }
    }
}
