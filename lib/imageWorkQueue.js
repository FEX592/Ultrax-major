'use strict';

const { errorBox } = require('./styleBox');
const { logError } = require('./errorLogger');

const MAX_CONCURRENT_JOBS = 2;
const MAX_QUEUED_JOBS = 12;
const USER_COOLDOWN_MS = 15_000;
const JOB_TIMEOUT_MS = 75_000;

const queue = [];
const lastAcceptedAt = new Map();
let activeJobs = 0;

class UserFacingImageError extends Error {
  constructor(message, code = 'IMAGE_USER_MESSAGE') {
    super(message);
    this.name = 'UserFacingImageError';
    this.code = code;
  }
}

function userFacingImageError(message, code) {
  return new UserFacingImageError(message, code);
}

function pruneCooldowns(now = Date.now()) {
  for (const [userId, acceptedAt] of lastAcceptedAt) {
    if (now - acceptedAt > USER_COOLDOWN_MS * 4) lastAcceptedAt.delete(userId);
  }
}

function processQueue() {
  while (activeJobs < MAX_CONCURRENT_JOBS && queue.length) {
    const job = queue.shift();
    activeJobs += 1;

    Promise.resolve()
      .then(job.run)
      .then(job.resolve, job.reject)
      .finally(() => {
        activeJobs -= 1;
        processQueue();
      });
  }
}

function queueImageWork({ userId, label, run, now = Date.now() }) {
  pruneCooldowns(now);
  const previous = lastAcceptedAt.get(userId) || 0;
  const remaining = USER_COOLDOWN_MS - (now - previous);

  if (remaining > 0) {
    return Promise.reject(userFacingImageError(
      `Please wait ${Math.ceil(remaining / 1000)} second(s) before another image task.`,
      'IMAGE_COOLDOWN',
    ));
  }
  if (queue.length >= MAX_QUEUED_JOBS) {
    return Promise.reject(userFacingImageError(
      'The image queue is busy. Please try again shortly.',
      'IMAGE_QUEUE_FULL',
    ));
  }

  lastAcceptedAt.set(userId, now);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(userFacingImageError(
        `${label || 'Image'} processing took too long. Please try a smaller image.`,
        'IMAGE_TIMEOUT',
      ));
    }, JOB_TIMEOUT_MS);
    timeout.unref?.();

    queue.push({
      resolve: value => {
        clearTimeout(timeout);
        resolve(value);
      },
      reject: error => {
        clearTimeout(timeout);
        reject(error);
      },
      run,
    });
    processQueue();
  });
}

async function runQueuedImageCommand({ sock, chatId, message, senderId, label, run }) {
  try {
    return await queueImageWork({ userId: senderId, label, run });
  } catch (error) {
    const raw = String(error?.message || '');
    const hasExplicitSafeMessage = error instanceof UserFacingImageError;
    const safe = hasExplicitSafeMessage
      ? raw
      : `${label || 'Media conversion'} failed. Please try another supported file.`;
    if (!hasExplicitSafeMessage) logError(`[${label || 'Media'}] detailed processing failure:`, error);
    await sock.sendMessage(chatId, { text: errorBox(safe) }, { quoted: message });
    return null;
  }
}

function getImageQueueStatus() {
  return { activeJobs, queuedJobs: queue.length, maxConcurrentJobs: MAX_CONCURRENT_JOBS, maxQueuedJobs: MAX_QUEUED_JOBS };
}

module.exports = {
  JOB_TIMEOUT_MS,
  MAX_CONCURRENT_JOBS,
  MAX_QUEUED_JOBS,
  USER_COOLDOWN_MS,
  UserFacingImageError,
  getImageQueueStatus,
  queueImageWork,
  runQueuedImageCommand,
  userFacingImageError,
};
