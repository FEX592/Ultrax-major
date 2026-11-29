'use strict';

function createCpuSampler({ now = Date.now, cpuUsage = process.cpuUsage } = {}) {
    let previousAt = now();
    let previousCpu = cpuUsage();

    return {
        sample() {
            const currentAt = now();
            const currentCpu = cpuUsage();
            const elapsedMs = Math.max(1, currentAt - previousAt);
            const userMs = Math.max(0, currentCpu.user - previousCpu.user) / 1000;
            const systemMs = Math.max(0, currentCpu.system - previousCpu.system) / 1000;

            previousAt = currentAt;
            previousCpu = currentCpu;

            return {
                elapsedMs,
                userMs,
                systemMs,
                totalPercent: ((userMs + systemMs) / elapsedMs) * 100,
            };
        },
    };
}

function createDispatchMetrics() {
    let count = 0;
    let totalMs = 0;
    let maxMs = 0;

    return {
        record(durationMs) {
            const safeDuration = Math.max(0, Number(durationMs) || 0);
            count += 1;
            totalMs += safeDuration;
            maxMs = Math.max(maxMs, safeDuration);
        },
        takeSnapshot() {
            const snapshot = {
                count,
                averageMs: count ? totalMs / count : 0,
                maxMs,
            };
            count = 0;
            totalMs = 0;
            maxMs = 0;
            return snapshot;
        },
    };
}

module.exports = { createCpuSampler, createDispatchMetrics };
