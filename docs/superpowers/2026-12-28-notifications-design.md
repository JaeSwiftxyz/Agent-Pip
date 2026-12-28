# Notifications

The desktop app shows a system notification when Pip needs an approval, finishes, pauses at the step limit or hits an error, but only while his window is not in front. It names the session and never includes file contents or the reply. Clicking it opens that session. Returning to the window clears them, and a session only ever has its latest one.

The engine reports the news and the app shows it, because a hidden page may update only once a minute. If the system refuses, Pip bounces in the Dock instead. Stopping a reply yourself is not news.

The page keeps the open session in its address (`#<id>`), which is how a click opens the right one; it also means a reload stays put.

Not included: notifications in the browser version, a setting (the system's own notification settings cover it), approving from the notification.
