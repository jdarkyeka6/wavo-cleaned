-- Chat attachments are no longer readable by anyone with the link. The app
-- signs each URL for the people in the conversation (see the previous
-- migration). Undo with: update storage.buckets set public = true where id = 'chat-files';
update storage.buckets set public = false where id = 'chat-files';
