'use strict';

// A nonzero controlled exit tells a Pterodactyl Node process that the staged
// update needs a fresh top-level boot. Exit code 0 is commonly interpreted as
// a deliberate stop and can leave a verified update staged but inactive.
//
// A runtime can only notify its parent over IPC. The Master and Single
// supervisors intentionally treat this message as a request to terminate the
// entire bot process with this code; they must not recycle just a worker.
const HOSTED_UPDATE_RESTART_CODE = 75;

function requestHostedUpdateRestart(processRef, details = {}) {
    if (typeof processRef?.send === 'function') {
        processRef.send({ type: 'ultrax_hosted_update_restart', ...details });
        return 'top-level-supervisor';
    }
    processRef.exit(HOSTED_UPDATE_RESTART_CODE);
    return 'panel';
}

module.exports = { HOSTED_UPDATE_RESTART_CODE, requestHostedUpdateRestart };
