const { EventEmitter } = require('events');

/** In-process event bus feeding the Server-Sent Events stream for the live console. */
const bus = new EventEmitter();
bus.setMaxListeners(100);

module.exports = bus;
