/**
 * @crysnpvax
 *
 * File: lib/Utils/native-flow.js
 * About: Native flow module for the Plogme WhatsApp protocol client.
 * Important exports: parseNativeFlowResponse, parseWhatsAppFlowResponse, buildWhatsAppFlowButton, makeWhatsAppFlowButton
 * Directions: Import the listed exports and preserve protocol, validation, and compatibility invariants when modifying.
 *
 * Copyright and attribution notice.
 * Do not copy, reproduce, redistribute, modify, or create derivative works
 * from this source without explicit written permission.
 */
const parseJsonObject = (value) => {
    if (!value) {
        return {};
    }
    if (typeof value === 'object') {
        return value;
    }
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' ? parsed : {};
    }
    catch {
        return {};
    }
};

const extractFlowFormData = (flowResponse, params = {}) => {
    const formData = {};
    for (const screen of Array.isArray(flowResponse?.response) ? flowResponse.response : []) {
        for (const component of screen?.components || []) {
            const name = component?.name;
            if (!name) {
                continue;
            }
            if (params[name] !== undefined) {
                formData[name] = params[name];
            }
            const value = component.componentData?.componentValue ?? component.value;
            if (value !== undefined) {
                formData[name] = value;
            }
        }
    }
    return formData;
};

/**
 * Extracts a native-flow response from an incoming WhatsApp message.
 * Supports ordinary quick replies, single-select responses, and WhatsApp Flow
 * form responses carried by nativeFlowResponseMessage.paramsJson.
 */
export const parseNativeFlowResponse = (message) => {
    const content = message?.message || message;
    const response = content?.interactiveResponseMessage?.nativeFlowResponseMessage ||
        content?.nativeFlowResponseMessage;
    if (!response) {
        return null;
    }
    const params = parseJsonObject(response.paramsJson);
    const waFlowResponseParams = parseJsonObject(params.wa_flow_response_params || params.waFlowResponseParams);
    const flowResponse = parseJsonObject(waFlowResponseParams.response_message || waFlowResponseParams.responseMessage);
    const actionPayload = params.flow_action_payload || params.flowActionPayload || {};
    const formData = extractFlowFormData(flowResponse, params);
    const flowToken = params.flow_token || params.flowToken;
    const flowTokenPayload = typeof flowToken === 'string' ? parseJsonObject(flowToken) : {};
    const data = params.data || params.response || params.form_data || params.formData || actionPayload.data || formData;
    return {
        name: response.name || '',
        version: response.version,
        paramsJson: response.paramsJson || '',
        params,
        isFlow: response.name === 'galaxy_message' || response.name === 'flow' ||
            !!(params.flow_id || params.flow_token || params.flow_message_version),
        flowId: params.flow_id || params.flowId || waFlowResponseParams.flow_id || waFlowResponseParams.flowId,
        flowToken,
        flowTokenPayload: Object.keys(flowTokenPayload).length ? flowTokenPayload : undefined,
        flowName: waFlowResponseParams.flow_name || waFlowResponseParams.flowName,
        flowTitle: waFlowResponseParams.title,
        flowCreationSource: waFlowResponseParams.flow_creation_source || waFlowResponseParams.flowCreationSource,
        screen: params.screen || actionPayload.screen,
        action: params.flow_action || params.flowAction || actionPayload.action,
        actionPayload,
        data,
        flowResponse: Object.keys(flowResponse).length ? flowResponse : undefined,
        screens: flowResponse.screens || [],
        formData,
        buttonId: params.id || params.button_id || params.buttonId,
        displayText: params.display_text || params.displayText,
        raw: response
    };
};

/**
 * Extracts only completed or navigated WhatsApp Flow data from a message.
 * Returns null for ordinary native-flow buttons.
 */
export const parseWhatsAppFlowResponse = (message) => {
    const response = parseNativeFlowResponse(message);
    if (!response?.isFlow) {
        return null;
    }
    return response;
};

/** Extracts the common answers from a submitted WhatsApp support/CSAT feedback Flow. */
export const parseWhatsAppFeedbackResponse = (message) => {
    const response = parseWhatsAppFlowResponse(message);
    if (!response) {
        return null;
    }
    const { satisfaction_level, question_answered, improvement_suggestion } = response.formData;
    if (satisfaction_level === undefined && question_answered === undefined && improvement_suggestion === undefined) {
        return null;
    }
    return {
        ...response,
        feedback: {
            satisfactionLevel: satisfaction_level,
            questionAnswered: question_answered,
            improvementSuggestion: improvement_suggestion
        }
    };
};

/**
 * Builds the native-flow button payload used to launch a published WhatsApp Flow.
 * The caller must own the Flow ID/token and publish the Flow through Meta's
 * WhatsApp Flows API or Flow Builder.
 */
export const buildWhatsAppFlowButton = ({
    flowId,
    flowToken,
    cta = 'Open form',
    action = 'navigate',
    actionPayload,
    mode = 'published',
    flowMessageVersion = '3',
    metadata,
    name = 'galaxy_message'
} = {}) => {
    if (!flowId) {
        throw new TypeError('flowId is required to launch a WhatsApp Flow');
    }
    if (!flowToken) {
        throw new TypeError('flowToken is required to launch a WhatsApp Flow');
    }
    return {
        name,
        flow_message_version: String(flowMessageVersion),
        flow_token: String(flowToken),
        flow_id: String(flowId),
        flow_cta: String(cta),
        flow_action: action,
        ...(actionPayload ? { flow_action_payload: actionPayload } : {}),
        ...(metadata ? { flow_metadata: metadata } : {})
    };
};

export const makeWhatsAppFlowButton = (flow) => ({
    name: flow?.nativeFlowName || 'galaxy_message',
    buttonParamsJson: JSON.stringify(buildWhatsAppFlowButton(flow))
});

/**
 * Builds WhatsApp's native appointment-booking confirmation button.
 * The appointment times should be ISO-8601 strings with an explicit timezone.
 */
export const buildBookingConfirmationButton = ({ location, startDatetime, endDatetime, email } = {}) => {
    if (typeof location !== 'string' || !location.trim()) {
        throw new TypeError('location is required for a booking confirmation');
    }
    for (const [name, value] of [['startDatetime', startDatetime], ['endDatetime', endDatetime]]) {
        if (typeof value !== 'string' || !value.trim() || Number.isNaN(Date.parse(value))) {
            throw new TypeError(`${name} must be a valid ISO-8601 datetime`);
        }
        if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
            throw new TypeError(`${name} must include an explicit timezone`);
        }
    }
    if (Date.parse(endDatetime) <= Date.parse(startDatetime)) {
        throw new TypeError('endDatetime must be later than startDatetime');
    }
    if (email !== undefined && typeof email !== 'string') {
        throw new TypeError('email must be a string when provided');
    }
    const params = {
        location,
        start_datetime: startDatetime,
        end_datetime: endDatetime,
        ...(email ? { email } : {})
    };
    return {
        name: 'booking_confirmation',
        buttonParamsJson: JSON.stringify(params)
    };
};

/**
 * Builds WhatsApp's native contact-information request button.
 * The observed wire shape has only the action name; optional parameters are
 * preserved when a caller explicitly supplies a non-empty object.
 */
export const buildRequestContactInfoButton = ({ buttonParams } = {}) => {
    if (buttonParams === undefined) {
        return { name: 'request_contact_info' };
    }
    if (!buttonParams || typeof buttonParams !== 'object' || Array.isArray(buttonParams)) {
        throw new TypeError('buttonParams must be an object when provided');
    }
    const serialized = JSON.stringify(buttonParams);
    return serialized === '{}'
        ? { name: 'request_contact_info' }
        : { name: 'request_contact_info', buttonParamsJson: serialized };
};
