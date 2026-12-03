import { createComponent, createIntegration } from '@gitbook/runtime';

const DEFAULT_API_BASE = 'https://cuppai.top';

type CuppaState = {
    topic: string;
    status: 'idle' | 'generating' | 'completed' | 'failed';
    jobId: string;
    videoUrl: string;
    progress: number;
    stage: string;
    error: string;
};

type RuntimeContext = {
    environment?: {
        secrets?: Record<string, string | undefined>;
        site?: {
            configuration?: Record<string, unknown>;
        };
        installation?: {
            configuration?: Record<string, unknown>;
        };
    };
};

function configValue(context: RuntimeContext, key: string): string {
    const siteConfig = context.environment?.site?.configuration || {};
    const installationConfig = context.environment?.installation?.configuration || {};
    return String(siteConfig[key] || installationConfig[key] || '').trim();
}

type RuntimeElement = {
    dynamicState: (key: keyof CuppaState) => unknown;
};

function stateValue(element: any, key: string): string {
    const direct = element?.state?.[key];
    if (typeof direct === 'string') return direct;
    if (direct && typeof direct === 'object' && typeof direct.value === 'string') return direct.value;
    const dynamic = element?.dynamicState?.(key);
    if (typeof dynamic === 'string') return dynamic;
    if (dynamic && typeof dynamic === 'object' && typeof dynamic.value === 'string') return dynamic.value;
    return '';
}

function readSecret(context: RuntimeContext, key: string): string {
    return String(context.environment?.secrets?.[key] || '').trim();
}

function apiBase(context: RuntimeContext): string {
    return (configValue(context, 'cuppa_api_base') || readSecret(context, 'CUPPA_API_BASE') || DEFAULT_API_BASE).replace(/\/+$/, '');
}

function apiKey(context: RuntimeContext): string {
    return configValue(context, 'cuppa_api_key') || readSecret(context, 'CUPPA_API_KEY');
}

async function callCuppa(
    context: RuntimeContext,
    path: string,
    init: RequestInit = {}
): Promise<Record<string, unknown>> {
    const key = apiKey(context);
    if (!key) {
        throw new Error('Cuppa API key is not configured. Ask a GitBook admin to add a Cuppa API key in the integration settings. Create one at cuppai.top/dashboard → API keys.');
    }

    const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
    const response = await fetch(`${apiBase(context)}${path}`, {
        ...init,
        headers: {
            ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
            'X-API-Key': key,
            ...(init.headers || {}),
        },
    });

    const text = await response.text();
    let body: Record<string, unknown> = {};
    if (text) {
        try {
            body = JSON.parse(text) as Record<string, unknown>;
        } catch {
            body = { detail: text };
        }
    }

    if (!response.ok) {
        const detail = String(body.detail || body.error || `Cuppa request failed (${response.status})`);
        throw new Error(detail);
    }

    return body;
}

const cuppaVideoBlock = createComponent({
    componentId: 'cuppa-video',
    initialState: (props: any): CuppaState => ({
        topic: String(props?.topic || ''),
        status: props?.videoUrl ? 'completed' : 'idle',
        jobId: String(props?.jobId || ''),
        videoUrl: String(props?.videoUrl || ''),
        progress: props?.videoUrl ? 100 : 0,
        stage: props?.videoUrl ? 'completed' : '',
        error: '',
    }),
    action: (async (element: any, action: any, context: RuntimeContext): Promise<any> => {
        const baseState = element?.state || {};
        const baseProps = element?.props || {};
        if (action.action === 'generate') {
            const topic = stateValue(element, 'topic').trim();
            if (!topic) {
                return { state: { ...baseState, error: 'Enter a topic or paste a documentation URL first.' } };
            }

            try {
                const isUrl = /^https?:\/\//i.test(topic);
                let data: Record<string, unknown>;
                const promptText = `Create a concise technical documentation explainer about: ${topic}. Prefer terminal, code_diff, api_request, error_fix, quickstart, verify, architecture, auth_flow, release_notes, security_warning, prerequisites and code_explainer scenes where useful.`;

                if (isUrl) {
                    const form = new FormData();
                    form.set('url', topic);
                    form.set('title', topic.slice(0, 120));
                    form.set('prompt', promptText);
                    form.set('max_slides', '8');
                    form.set('video_mode', 'technical');
                    form.set('source_type', 'docs');
                    form.set('voice', 'en-US-GuyNeural');
                    data = await callCuppa(context, '/api/handdrawer/generate-from-url', {
                        method: 'POST',
                        body: form,
                    });
                } else {
                    data = await callCuppa(context, '/api/handdrawer/generate-from-doc', {
                        method: 'POST',
                        body: JSON.stringify({
                            title: topic.slice(0, 120),
                            document_text: topic,
                            user_prompt: promptText,
                            max_slides: 8,
                            video_mode: 'technical',
                            source_type: 'docs',
                            voice: 'en-US-GuyNeural',
                        }),
                    });
                }

                return {
                    state: {
                        status: 'generating',
                        jobId: String(data.job_id || ''),
                        videoUrl: '',
                        progress: 0,
                        stage: 'queued',
                        error: '',
                    },
                };
            } catch (error) {
                return {
                    state: {
                        status: 'failed',
                        error: error instanceof Error ? error.message : String(error),
                    },
                };
            }
        }

        if (action.action === 'refresh') {
            const jobId = stateValue(element, 'jobId').trim();
            if (!jobId) {
                return { state: { ...baseState, error: 'No Cuppa job to refresh yet.' } };
            }

            try {
                const data = await callCuppa(context, `/api/status/${encodeURIComponent(jobId)}`);
                const status = String(data.status || '').toLowerCase();
                const videoUrl = String(data.video_url || '');
                const progress = Number(data.progress || 0);
                const stage = String(data.stage || '');

                if (status === 'failed') {
                    return {
                        state: {
                            status: 'failed',
                            progress,
                            stage,
                            error: String(data.error || 'Cuppa could not generate this video.'),
                        },
                    };
                }

                if (status === 'completed' && videoUrl) {
                    return {
                        state: {
                            status: 'completed',
                            progress: 100,
                            stage: 'completed',
                            videoUrl,
                            error: '',
                        },
                    };
                }

                return {
                    state: {
                        status: 'generating',
                        progress,
                        stage: stage || 'generating',
                        error: '',
                    },
                };
            } catch (error) {
                return {
                    state: {
                        error: error instanceof Error ? error.message : String(error),
                    },
                };
            }
        }

        if (action.action === 'reset') {
            return {
                state: {
                    topic: '',
                    status: 'idle',
                    jobId: '',
                    videoUrl: '',
                    progress: 0,
                    stage: '',
                    error: '',
                },
            };
        }

        return {};
    }) as any,
    render: async (element: { state: CuppaState }) => {
        const { state } = element;
        return (
            <block>
                <vstack>
                    <text style="bold">Cuppa explainer video</text>
                    <text>
                        Turn this documentation into a short hand-drawn explainer video.
                    </text>
                    <text>Paste this page's URL, or enter a topic</text>
                    <textinput
                        state="topic"
                        placeholder="e.g. GitFlow branch model"
                    />
                    <hstack>
                        <button
                            label={state.status === 'generating' ? 'Generating…' : 'Generate video'}
                            style="primary"
                            onPress={{ action: 'generate' }}
                        />
                        {state.status === 'generating' ? (
                            <button label="Refresh status" onPress={{ action: 'refresh' }} />
                        ) : null}
                        {state.status !== 'idle' ? (
                            <button label="Reset" onPress={{ action: 'reset' }} />
                        ) : null}
                    </hstack>
                    {state.error ? <text>{state.error}</text> : null}
                    {state.status === 'generating' ? (
                        <text>{`${state.stage || 'Generating'} · ${state.progress}%`}</text>
                    ) : null}
                    {state.status === 'completed' && state.videoUrl ? (
                        <vstack>
                            <text>Your video is ready.</text>
                            <webframe source={{ url: state.videoUrl }} aspectRatio={16 / 9} />
                            <hstack>
                                <button
                                    label="Open video"
                                    style="primary"
                                    onPress={{ action: '@ui.url.open', url: state.videoUrl }}
                                />
                                <button
                                    label="Download MP4"
                                    onPress={{ action: '@ui.url.open', url: state.videoUrl }}
                                />
                            </hstack>
                        </vstack>
                    ) : null}
                </vstack>
            </block>
        );
    },
});

export default createIntegration({
    components: [cuppaVideoBlock],
});
