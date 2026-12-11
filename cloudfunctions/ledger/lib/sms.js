'use strict';

/**
 * 短信通道，可插拔。原因很实际：
 * - 腾讯云短信没有免费额度，且条款禁止「金融相关内容」，签名可能被拒；
 * - 需要能随时换成邮件、其他服务商，甚至先不接（开发期用 devCode）。
 *
 * 三种实现：
 *   tencent  腾讯云短信（需 SMS_SECRET_ID / SMS_SECRET_KEY / SMS_SDK_APP_ID / SMS_SIGN_NAME / 模板 ID）
 *   webhook  把 { phone, code, purpose } POST 到你自己的转发服务（邮件、Server 酱等）
 *   none     未配置，requestCode 会明确报错，不会假装发出去
 */

function createTencentSms(env) {
  let client = null;
  let SmsClient = null;

  function ensureClient() {
    if (client) return client;
    let sdk;
    try {
      sdk = require('tencentcloud-sdk-nodejs');
    } catch (e) {
      throw new Error('云函数未安装 tencentcloud-sdk-nodejs，无法发送短信');
    }
    SmsClient = sdk.sms.v20210111.Client;
    client = new SmsClient({
      credential: { secretId: env.SMS_SECRET_ID, secretKey: env.SMS_SECRET_KEY },
      region: env.SMS_REGION || 'ap-guangzhou',
      profile: { httpProfile: { endpoint: 'sms.tencentcloudapi.com', reqTimeout: 10 } }
    });
    return client;
  }

  return {
    name: 'tencent',
    enabled: true,
    send: async function (phone, code, purpose) {
      const templateId = purpose === 'bind'
        ? (env.SMS_TEMPLATE_BIND || env.SMS_TEMPLATE_ID)
        : purpose === 'login'
          ? (env.SMS_TEMPLATE_LOGIN || env.SMS_TEMPLATE_ID)
          : (env.SMS_TEMPLATE_REGISTER || env.SMS_TEMPLATE_ID);
      if (!templateId) throw new Error('未配置短信模板 ID');
      const res = await ensureClient().SendSms({
        PhoneNumberSet: ['+86' + phone],
        SmsSdkAppId: env.SMS_SDK_APP_ID,
        SignName: env.SMS_SIGN_NAME,
        TemplateId: templateId,
        TemplateParamSet: [code, '5']
      });
      const status = res && res.SendStatusSet && res.SendStatusSet[0];
      if (!status || status.Code !== 'Ok') {
        throw new Error('短信网关返回：' + ((status && status.Message) || '未知错误'));
      }
      return true;
    }
  };
}

function createWebhookSms(url, token) {
  return {
    name: 'webhook',
    enabled: true,
    send: async function (phone, code, purpose) {
      const res = await fetch(url, {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
        body: JSON.stringify({ phone: phone, code: code, purpose: purpose })
      });
      if (!res.ok) throw new Error('转发服务返回 ' + res.status);
      return true;
    }
  };
}

function createSms(env) {
  const e = env || {};
  if (e.SMS_SECRET_ID && e.SMS_SECRET_KEY && e.SMS_SDK_APP_ID && e.SMS_SIGN_NAME) {
    return createTencentSms(e);
  }
  if (e.SMS_WEBHOOK_URL) return createWebhookSms(e.SMS_WEBHOOK_URL, e.SMS_WEBHOOK_TOKEN);
  return { name: 'none', enabled: false, send: async function () { throw new Error('短信通道未配置'); } };
}

module.exports = { createSms, createTencentSms, createWebhookSms };
