# Profile unread counts

Follow ForYouChatInboxes, ForYouChatInboxModel and ForYouActivitySummaryModel. Count one per room with unread_count > 0, plus requests.unread from the named inbox folder. The Chats button opens only the selected inbox and shows that inbox's unread messages and requests. The profile switcher includes Activity for each owned profile. It never changes the acting identity or marks anything read. No school-account counts. Like iOS on first load, counts cover the first 30 rooms. Long inactive inboxes may have additional unread rooms beyond the first page.

Require the existing For You and chat flags and a selected profile. Turning off messaging drops the indicators without touching read state. There is no ranking, experiment, push, database or remote cache change. All counts use existing endpoints. Keep numbers in memory for 30 seconds, no names, messages or persistent storage. Bound the work to one selected inbox read on the visible Chats surface. Opening the switcher needs at most five inbox reads plus one Activity summary, reusing recent counts. No idle polling. Use the app's existing event stream and refresh just the affected profile after a burst. Test stale replies, profile changes, event scope, backgrounding and gate removal.

## Copy

The visible badge uses a number or “99+”. The accessible label is “{count} unread”.
