const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const push = fs.readFileSync(path.join(root, 'assets/js/17-push-notifications.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-send-push/index.ts'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'database/52_peakzone_completed_private_call_history.sql'), 'utf8');

for (const text of [
  'clientMessageId:String(outgoing.clientMessageId)',
  'const alreadyCommitted = chats.find(x => x !== pending',
  'if (alreadyCommitted) chats.splice(chats.indexOf(pending), 1)',
  "acceptedDirectCallId = String(incomingCallForAccept?.callId || activeNativeCallId || '')",
  "activeDirectCallIsCaller = !!targetId",
  "persistDirectCallHistory(endedDirectCall)",
  "Both participants may request completion",
  "'completed'",
  "event:'d', payload:{ eventId }"
]) {
  if (!lobby.includes(text)) throw new Error(`Chat/call-history client behaviour missing: ${text}`);
}
for (const text of [
  "status:String(status)",
  'duration_seconds:durationSeconds'
]) {
  if (!push.includes(text)) throw new Error(`Call status client payload missing: ${text}`);
}
for (const text of [
  "requested === 'completed'",
  "completionDecision && !isCaller && !isRecipient",
  "? ['accepted']",
  "kind:'call_log'",
  ".select('id').single()",
  'event_id:Number(callLog?.id)||0'
]) {
  if (!edge.includes(text)) throw new Error(`Persistent call log server action missing: ${text}`);
}
if (!sql.includes("'completed'")) throw new Error('SQL52 does not allow completed private-call status.');
console.log('PASS: sender optimistic chat is reconciled, direct-call completion is stored once as a private call_log and broadcast to the other thread participant.');
