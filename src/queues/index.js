const { Queue } = require('bullmq');
const { redis } = require('../config');

// Cola principal para tareas recurrentes
const mainQueue = new Queue('main-queue', { connection: redis });

module.exports = { mainQueue }; 