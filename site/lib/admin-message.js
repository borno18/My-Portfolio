export const topicHeader = /^Topic:[ \t]*([^\r\n]+)\r?\n[ \t]*\r?\n/i;
export const topic = item => item.message.match(topicHeader)?.[1].trim();
export const summary = item => topic(item) || item.message.split(/\r?\n/).find(line => line.trim())?.trim().slice(0, 100) || 'Contact message';
export const date = value => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(value));
