import { it, vi, expect, beforeEach, afterEach, describe } from 'vitest'
import { createFetchClient, fetchHttpClient } from '../src/http/fetchClient'
import { HttpResponseError, HttpCancelledError, HttpNetworkError } from '../src/http/errors'

describe('fetchClient', () => {
    let originalFetch

    beforeEach(() => {
        originalFetch = global.fetch
    })

    afterEach(() => {
        global.fetch = originalFetch
        vi.restoreAllMocks()
    })

    it('exports a default fetchHttpClient instance', () => {
        expect(fetchHttpClient).toBeDefined()
        expect(typeof fetchHttpClient.request).toBe('function')
    })

    it('can create a custom fetch client with options', () => {
        const client = createFetchClient({ baseURL: 'https://laravel.com' })
        expect(client).toBeDefined()
        expect(typeof client.request).toBe('function')
    })

    it('makes a successful GET request', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({ data: 'test' }),
        })

        const response = await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })

        expect(response.status).toBe(200)
        expect(response.data).toEqual({ data: 'test' })
        expect(global.fetch).toHaveBeenCalledWith(
            'https://laravel.com/api/users',
            expect.objectContaining({ method: 'GET' }),
        )
    })

    it('makes a POST request with JSON data', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 201,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({ id: 1 }),
        })

        const response = await fetchHttpClient.request({
            method: 'post',
            url: 'https://laravel.com/api/users',
            data: { name: 'John' },
        })

        expect(response.status).toBe(201)
        expect(global.fetch).toHaveBeenCalledWith(
            'https://laravel.com/api/users',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ name: 'John' }),
            }),
        )
    })

    it('makes a QUERY request with JSON data and the XSRF header', async () => {
        global.document = { cookie: 'XSRF-TOKEN=test-token' }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'query',
            url: '/api/users/search',
            data: { name: 'John' },
        })

        expect(global.fetch).toHaveBeenCalledWith(
            '/api/users/search',
            expect.objectContaining({
                method: 'QUERY',
                body: JSON.stringify({ name: 'John' }),
                headers: expect.objectContaining({
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': 'test-token',
                }),
            }),
        )

        delete global.document
    })

    it('builds URL with base URL', async () => {
        const client = createFetchClient()

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await client.request({
            method: 'get',
            url: '/api/users',
            baseURL: 'https://laravel.com',
        })

        expect(global.fetch).toHaveBeenCalledWith(
            'https://laravel.com/api/users',
            expect.any(Object),
        )
    })

    it('builds query string from params', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
            params: { page: 1, limit: 10 },
        })

        expect(global.fetch).toHaveBeenCalledWith(
            'https://laravel.com/api/users?page=1&limit=10',
            expect.any(Object),
        )
    })

    it('builds query string with array params', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
            params: { ids: [1, 2, 3] },
        })

        expect(global.fetch).toHaveBeenCalledWith(
            expect.stringContaining('ids%5B%5D=1'),
            expect.any(Object),
        )
    })

    it('throws HttpResponseError for 4xx responses', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 422,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({ errors: { name: ['Required'] } }),
        })

        await expect(fetchHttpClient.request({
            method: 'post',
            url: 'https://laravel.com/api/users',
            data: {},
        })).rejects.toThrow(HttpResponseError)
    })

    it('throws HttpResponseError for 5xx responses', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 500,
            headers: new Headers({ 'content-type': 'text/plain' }),
            text: () => Promise.resolve('Server Error'),
        })

        await expect(fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })).rejects.toThrow(HttpResponseError)
    })

    it('throws HttpCancelledError when request is aborted', async () => {
        const controller = new AbortController()

        global.fetch = vi.fn().mockImplementationOnce(() => {
            controller.abort()
            const error = new DOMException('Aborted', 'AbortError')
            return Promise.reject(error)
        })

        await expect(fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
            signal: controller.signal,
        })).rejects.toThrow(HttpCancelledError)
    })

    it('throws HttpNetworkError for network failures', async () => {
        global.fetch = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))

        await expect(fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })).rejects.toThrow(HttpNetworkError)
    })

    describe('timeout', () => {
        // Like fetch: pending until its signal aborts, then rejected with the
        // signal's reason, at once if it has already aborted.
        const fetchUntilAborted = () => vi.fn().mockImplementation((_, { signal }) => new Promise((_, reject) => {
            const abort = () => reject(signal.reason)

            if (signal.aborted) {
                abort()
            } else {
                signal.addEventListener('abort', abort)
            }
        }))

        beforeEach(() => vi.useFakeTimers())

        afterEach(() => vi.useRealTimers())

        it('throws HttpNetworkError when the request times out', async () => {
            global.fetch = fetchUntilAborted()

            const request = fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                timeout: 1000,
            })
            const assertion = expect(request).rejects.toThrow(new HttpNetworkError('Request timed out after 1000ms'))

            await vi.advanceTimersByTimeAsync(1000)
            await assertion
        })

        it('applies the timeout when a signal is given', async () => {
            global.fetch = fetchUntilAborted()

            const request = fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal: new AbortController().signal,
                timeout: 1000,
            })
            const assertion = expect(request).rejects.toThrow(HttpNetworkError)

            await vi.advanceTimersByTimeAsync(1000)
            await assertion
        })

        it('throws HttpCancelledError when the given signal aborts before the timeout', async () => {
            global.fetch = fetchUntilAborted()
            const controller = new AbortController()

            const request = fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal: controller.signal,
                timeout: 1000,
            })
            const assertion = expect(request).rejects.toThrow(HttpCancelledError)

            controller.abort()
            await assertion
        })

        it('throws HttpCancelledError when the given signal aborts while the body is read', async () => {
            global.fetch = vi.fn().mockImplementation((_, { signal }) => Promise.resolve({
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: () => new Promise((_, reject) => {
                    signal.addEventListener('abort', () => reject(signal.reason))
                }),
            }))
            const controller = new AbortController()

            const request = fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal: controller.signal,
                timeout: 1000,
            })
            const assertion = expect(request).rejects.toThrow(HttpCancelledError)

            await vi.advanceTimersByTimeAsync(0)
            controller.abort()
            await assertion
        })

        it('does not listen to the given signal when the body cannot be prepared', async () => {
            const controller = new AbortController()
            const addEventListener = vi.spyOn(controller.signal, 'addEventListener')

            await expect(fetchHttpClient.request({
                method: 'post',
                url: 'https://laravel.com/api/users',
                data: { id: 1n },
                signal: controller.signal,
                timeout: 1000,
            })).rejects.toThrow(TypeError)

            expect(addEventListener).not.toHaveBeenCalled()
        })

        it('throws HttpCancelledError when the given signal is already aborted', async () => {
            global.fetch = fetchUntilAborted()
            const controller = new AbortController()
            controller.abort()

            await expect(fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal: controller.signal,
                timeout: 1000,
            })).rejects.toThrow(HttpCancelledError)
        })

        it('keeps the reason the given signal aborts with', async () => {
            global.fetch = fetchUntilAborted()
            const controller = new AbortController()
            const reason = new Error('expected reason')

            const request = fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal: controller.signal,
                timeout: 1000,
            })
            const assertion = expect(request).rejects.toBe(reason)

            controller.abort(reason)
            await assertion
        })

        it('throws HttpNetworkError when the given signal times out', async () => {
            global.fetch = fetchUntilAborted()
            const controller = new AbortController()

            const request = fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal: controller.signal,
                timeout: 1000,
            })
            const assertion = expect(request).rejects.toThrow(HttpNetworkError)

            controller.abort(new DOMException('Signal timed out', 'TimeoutError'))
            await assertion
        })

        it('uses a given signal it cannot listen to as is', async () => {
            global.fetch = vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: () => Promise.resolve({ ok: 1 }),
            })
            const signal = { aborted: false }

            const response = await fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal,
                timeout: 1000,
            })

            expect(response.data).toEqual({ ok: 1 })
            expect(global.fetch.mock.calls[0][1].signal).toBe(signal)
        })

        it('uses a given signal it cannot stop listening to as is', async () => {
            global.fetch = vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: () => Promise.resolve({ ok: 1 }),
            })
            const signal = { aborted: false, addEventListener: vi.fn() }

            const response = await fetchHttpClient.request({
                method: 'get',
                url: 'https://laravel.com/api/users',
                signal,
                timeout: 1000,
            })

            expect(response.data).toEqual({ ok: 1 })
            expect(signal.addEventListener).not.toHaveBeenCalled()
        })
    })

    it('parses text responses when content-type is not JSON', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/html' }),
            text: () => Promise.resolve('<html></html>'),
        })

        const response = await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com',
        })

        expect(response.data).toBe('<html></html>')
    })

    it('normalizes response headers to lowercase', async () => {
        const headers = new Headers()
        headers.set('Content-Type', 'application/json')
        headers.set('X-Custom-Header', 'value')

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers,
            json: () => Promise.resolve({}),
        })

        const response = await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })

        expect(response.headers['content-type']).toBe('application/json')
        expect(response.headers['x-custom-header']).toBe('value')
    })

    it('sets Content-Type to application/json for POST requests with data', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'post',
            url: 'https://laravel.com/api/users',
            data: { name: 'John' },
        })

        expect(global.fetch).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                headers: expect.objectContaining({
                    'Content-Type': 'application/json',
                }),
            }),
        )
    })

    it('does not set Content-Type for GET requests', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })

        const callArgs = global.fetch.mock.calls[0][1]
        expect(callArgs.headers['Content-Type']).toBeUndefined()
    })

    it('forwards the Accept header when provided', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
            headers: {
                'Accept': 'application/json',
            },
        })

        expect(global.fetch).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                headers: expect.objectContaining({
                    'Accept': 'application/json',
                }),
            }),
        )
    })

    it('passes custom headers', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
            headers: {
                'Authorization': 'Bearer token',
                'X-Custom': 'value',
            },
        })

        expect(global.fetch).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                headers: expect.objectContaining({
                    'Authorization': 'Bearer token',
                    'X-Custom': 'value',
                }),
            }),
        )
    })

    it('uses same-origin credentials', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })

        expect(global.fetch).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                credentials: 'same-origin',
            }),
        )
    })

    it('does not set Content-Type for FormData uploads', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const formData = new FormData()
        formData.append('file', new Blob(['test'], { type: 'text/plain' }), 'test.txt')

        await fetchHttpClient.request({
            method: 'post',
            url: 'https://laravel.com/api/upload',
            data: formData,
        })

        const callArgs = global.fetch.mock.calls[0][1]
        expect(callArgs.headers['Content-Type']).toBeUndefined()
        expect(callArgs.body).toBeInstanceOf(FormData)
    })

    it('does not set Content-Type when data contains files', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'post',
            url: 'https://laravel.com/api/upload',
            data: {
                name: 'test',
                file: new Blob(['test'], { type: 'text/plain' }),
            },
        })

        const callArgs = global.fetch.mock.calls[0][1]
        expect(callArgs.headers['Content-Type']).toBeUndefined()
        expect(callArgs.body).toBeInstanceOf(FormData)
    })

    it('appends big integers to FormData as digits', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        await fetchHttpClient.request({
            method: 'post',
            url: 'https://laravel.com/api/upload',
            data: {
                account_id: 900719925474099988n,
                nested: { id: -900719925474099988n },
                ids: [1n, 2n],
                file: new Blob(['test'], { type: 'text/plain' }),
            },
        })

        const body = global.fetch.mock.calls[0][1].body

        expect(body).toBeInstanceOf(FormData)
        expect(body.get('account_id')).toBe('900719925474099988')
        expect(body.get('nested[id]')).toBe('-900719925474099988')
        expect(body.get('ids[0]')).toBe('1')
        expect(body.get('ids[1]')).toBe('2')
    })

    it('inherits X-Requested-With from Laravel bootstrap config', async () => {
        global.window = {
            axios: {
                defaults: {
                    headers: {
                        common: {
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                    },
                },
            },
        }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient()

        await client.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })

        expect(global.fetch).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                headers: expect.objectContaining({
                    'X-Requested-With': 'XMLHttpRequest',
                }),
            }),
        )

        delete global.window
    })

    it('uses config.timeout when provided', async () => {
        vi.useFakeTimers()

        const abortSpy = vi.fn()
        global.AbortController = vi.fn().mockImplementation(function () {
            return { signal: { aborted: false }, abort: abortSpy }
        })

        global.fetch = vi.fn().mockImplementation(() => new Promise(() => {}))

        fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
            timeout: 5000,
        })

        vi.advanceTimersByTime(4999)
        expect(abortSpy).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)
        expect(abortSpy).toHaveBeenCalled()

        vi.useRealTimers()
    })

    it('falls back to 30000ms timeout when no timeout is configured', async () => {
        vi.useFakeTimers()

        const abortSpy = vi.fn()
        global.AbortController = vi.fn().mockImplementation(function () {
            return { signal: { aborted: false }, abort: abortSpy }
        })

        global.fetch = vi.fn().mockImplementation(() => new Promise(() => {}))

        fetchHttpClient.request({
            method: 'get',
            url: 'https://laravel.com/api/users',
        })

        vi.advanceTimersByTime(29999)
        expect(abortSpy).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)
        expect(abortSpy).toHaveBeenCalled()

        vi.useRealTimers()
    })

    it('extracts XSRF-TOKEN from cookies and adds X-XSRF-TOKEN header on POST requests', async () => {
        global.document = { cookie: 'other=value; XSRF-TOKEN=test%2Btoken' }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient()
        await client.request({ method: 'post', url: '/test', data: {} })

        expect(global.fetch).toHaveBeenCalledWith(
            '/test',
            expect.objectContaining({
                headers: expect.objectContaining({
                    'X-XSRF-TOKEN': 'test+token',
                }),
            }),
        )

        delete global.document
    })

    it('does not add X-XSRF-TOKEN header on GET requests', async () => {
        global.document = { cookie: 'XSRF-TOKEN=test-token' }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient()
        await client.request({ method: 'get', url: '/test' })

        const callArgs = global.fetch.mock.calls[0][1]
        expect(callArgs.headers['X-XSRF-TOKEN']).toBeUndefined()

        delete global.document
    })

    it('uses custom xsrfCookieName option', async () => {
        global.document = { cookie: 'MY-CSRF-TOKEN=custom-token-value' }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient({ xsrfCookieName: 'MY-CSRF-TOKEN' })
        await client.request({ method: 'post', url: '/test', data: {} })

        expect(global.fetch).toHaveBeenCalledWith(
            '/test',
            expect.objectContaining({
                headers: expect.objectContaining({
                    'X-XSRF-TOKEN': 'custom-token-value',
                }),
            }),
        )

        delete global.document
    })

    it('uses custom xsrfHeaderName option', async () => {
        global.document = { cookie: 'XSRF-TOKEN=my-token' }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient({ xsrfHeaderName: 'X-MY-CSRF-HEADER' })
        await client.request({ method: 'post', url: '/test', data: {} })

        expect(global.fetch).toHaveBeenCalledWith(
            '/test',
            expect.objectContaining({
                headers: expect.objectContaining({
                    'X-MY-CSRF-HEADER': 'my-token',
                }),
            }),
        )

        const callArgs = global.fetch.mock.calls[0][1]
        expect(callArgs.headers['X-XSRF-TOKEN']).toBeUndefined()

        delete global.document
    })

    it('does not add XSRF header when custom cookie is not found', async () => {
        global.document = { cookie: 'XSRF-TOKEN=default-token' }

        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient({ xsrfCookieName: 'NON-EXISTENT-COOKIE' })
        await client.request({ method: 'post', url: '/test', data: {} })

        const callArgs = global.fetch.mock.calls[0][1]
        expect(callArgs.headers['X-XSRF-TOKEN']).toBeUndefined()

        delete global.document
    })

    it('uses custom serializer option', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient({ serializer: () => '{"replaced":true}' })
        await client.request({ method: 'post', url: '/test', data: { name: 'test' } })

        expect(global.fetch).toHaveBeenCalledWith(
            '/test',
            expect.objectContaining({
                body: '{"replaced":true}',
            }),
        )
    })

    it('can change the serializer after creation', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({}),
        })

        const client = createFetchClient()
        client.setSerializer((data) => JSON.stringify(data, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)))
        await client.request({ method: 'post', url: '/test', data: { account_id: 900719925474099988n } })

        expect(global.fetch).toHaveBeenCalledWith(
            '/test',
            expect.objectContaining({
                body: '{"account_id":"900719925474099988"}',
            }),
        )
    })

})
