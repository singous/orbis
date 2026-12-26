const providers = [
  "qq.com", "163.com", "gmail.com", "outlook.com", "126.com", "foxmail.com",
  "icloud.com", "hotmail.com", "sina.com", "139.com", "yeah.net", "yahoo.com",
];

export function emailSuggestions(input: string) {
  const [local, domain = "", extra] = input.split("@");
  if (!local || extra !== undefined || /[\s,;<>]/.test(input)) return [];
  const prefix = domain.toLowerCase();
  return providers
    .filter(provider => provider !== prefix && provider.startsWith(prefix))
    .map(provider => local + "@" + provider);
}

// 候选只是建议。未输入完的账号不能生成一条待重试的保存请求。
export function isIncompleteEmail(value: string) {
  return !!value && !/^[^\s@]+@[^\s@]+$/.test(value);
}
