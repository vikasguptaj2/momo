# Privacy model

CaughtYouSlacking is local-first. Activity monitoring is disabled by default and starts only after an explicit user action. The app records the foreground process name and timing. Window titles are an opt-in setting because they may contain private filenames, meeting names or URLs.

The activity monitor collects neither keystroke contents, screenshots, browser history, clipboard data, camera input nor audio. Idle time is excluded from active app totals according to the user's configured threshold.

## Dictation and speech

Scout opens a microphone for an explicit tap or a focused Alt+M press. The selected English Windows recognizer processes up to 20 seconds of mono audio on the device. The app uses memory and anonymous pipes, with no recording, transcript files or speech network service. A partial draft stays in the chat that recorded it. Close or leave the chat to discard an unsent draft. Spoken replies start disabled and use installed Windows voices. Avoid enabling replies near people who should not hear your work.

Sending a command can create an ordinary work record. If you enable [personal sync](PERSONAL_CLOUD.md), task text and next steps can travel with those records. Raw audio, unsent drafts, microphone preferences and approved Scout memories are outside the sync projection. Memory proposals require separate approval. Workspace resources require a separate launch review.

## Local recovery

Verified accounts have separate Windows-protected credentials and local SQLite files. The live database, device-only profile backups and explicit SQLite exports are readable files. Protect them and use separate Windows logins on shared systems. For a signed-in account, automatic backups, restore review files, confirmed restores and retained rollback copies use authenticated encryption with a key protected by the Windows profile. Restoring them requires the original profile and account.

Verification and migration can temporarily open readable SQLite scratch files inside the local profile. Cleanup runs on return, on cancellation and on the next startup of that profile after a crash. Deleting a file does not guarantee physical erasure. Keep the Windows disk protected.

When upgrading an account profile, an older plaintext pending restore is kept as a protected recovery copy. Review and confirm it again before applying it. Earlier account rollback copies are also protected when that profile opens. If Windows key protection or storage space is unavailable, the original may remain readable until a later successful migration. Automatic rotation only prunes older automatic backups after verifying the new copy. Keep or discard recovery copies separately.

Users can stop tracking, disable the floating companion, adjust distraction thresholds and cooldowns, and delete activity/focus/reminder history. Deleting history does not delete application rules and preferences.
