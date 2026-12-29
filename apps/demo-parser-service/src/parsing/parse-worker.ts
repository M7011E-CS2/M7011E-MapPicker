import { type ParseResult, readDemo } from './demo-reader.js';

/**
 * The child process that parses ONE demo (started by ParseRunner). Its own process because the parser
 * is native code working on a file a user uploaded: a crash or an endless loop only kills this
 * process, and it starts with an empty environment, so it never sees a password or key.
 *
 * Arguments: the file path and the uploader's Steam64 ID. Answer: one ParseResult message.
 */
const [path, uploader] = process.argv.slice(2);

let result: ParseResult;
try {
  result = readDemo(path, uploader);
} catch {
  // The error text can contain player names or the path, so it is dropped on purpose.
  result = { ok: false, reason: 'PARSER_ERROR' };
}
// Disconnecting only after the message is sent lets the process end by itself.
process.send?.(result, () => process.disconnect());
