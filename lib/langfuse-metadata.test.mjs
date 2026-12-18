import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startJobkitObservation } from './langfuse-metadata.mjs';
const env = { LANGFUSE_TRACING_ENABLED:'true', LANGFUSE_PUBLIC_KEY:'pk-lf-test', LANGFUSE_SECRET_KEY:'sk-lf-test', LANGFUSE_BASE_URL:'https://us.cloud.langfuse.com' };
test('disabled and untrusted targets export nothing', async () => {
  let n=0;const send=async()=>{n++;return new Response()};
  await startJobkitObservation('cv-tailor','gpt-test',{env:{},send})(true);
  await startJobkitObservation('cv-tailor','gpt-test',{env:{...env,LANGFUSE_BASE_URL:'https://evil.example'},send})(true);
  assert.equal(n,0);
});
test('only model and token metadata leave the process', async () => {
  let request;const send=async (url,init)=>{request={url,init};return new Response()};
  const done=startJobkitObservation('cv-tailor','gpt-test',{env,send});
  await done(true,{prompt_tokens:7,completion_tokens:2,cv:'PRIVATE_CV'});await done(false);
  assert.equal(request.url,'https://us.cloud.langfuse.com/api/public/otel/v1/traces');
  assert.doesNotMatch(request.init.body,/PRIVATE_CV|sk-lf-test|pk-lf-test/);
  const span=JSON.parse(request.init.body).resourceSpans[0].scopeSpans[0].spans[0];
  assert.equal(span.status.code,1);assert.match(request.init.body,/usage_details/);
});
test('network failure cannot fail the user operation', async () => {
  const done=startJobkitObservation('job-evaluate','gpt-test',{env,send:()=>{throw new Error('failed')}});
  await assert.doesNotReject(done(false));
});
