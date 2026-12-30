import tokens from '@sorafujitani/document-design-system/tokens.css' with { type: 'text' };
import theme from '@sorafujitani/document-design-system/theme.css' with { type: 'text' };
import styles from './readers.css' with { type: 'text' };
import type { Status } from './readers';
import { siteDomain } from './site';

// Only insert user-supplied text in text nodes.
function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function page(title: string, content: string) {
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | ${siteDomain} | Sora Fujitani</title>
  <style>${tokens}\n${theme}\n${styles}</style>
</head>
<body class="sora-theme">
  <header>
    <a class="brand" href="/">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
        <rect x="4.5" y="10" width="15" height="11" rx="3"/>
        <path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2"/>
      </svg>${siteDomain}
    </a>
    <a href="/cdn-cgi/access/logout">ログアウト</a>
  </header>
  <main>
    <h1>${title}</h1>
    ${content}
  </main>
  <footer>Sora Fujitani</footer>
</body>
</html>`;
}

export function notice(message: string, back: string) {
  return page('お知らせ', `<p>${message}</p><a href="${back}">戻る</a>`);
}

export function readerPage(email: string, status: Status | null, retryMessage?: string) {
  const account = `<p class="identity">ログイン中のアカウント<strong>${escapeText(email)}</strong></p>`;
  if (!status) {
    return page('閲覧を申請する', `
      ${retryMessage !== undefined ? '<p role="alert">申請の完了を確認できませんでした。時間をおいて再試行してください。</p>' : ''}
      <p>管理者が確認するため、メールアドレスとメッセージを非公開の GitHub リポジトリに記録します。承認されると記事を読めます。</p>
      ${account}
      <form method="post" action="/request/">
        <label for="message">sorafujitaniがあなたを識別できる情報。 <small>任意・200文字まで</small></label>
        <textarea id="message" name="message" maxlength="200" rows="4" placeholder="名前とかニックネームとか">${escapeText(retryMessage ?? '')}</textarea>
        <button class="primary">${retryMessage !== undefined ? '再試行する' : '閲覧を申請する'}</button>
      </form>`);
  }
  const [title, message] = {
    pending: ['承認を待っています', '閲覧申請を受け付けました。管理者が確認するまでお待ちください。'],
    deploying: ['承認を反映しています', '反映後、このアカウントで記事を読めます。少し待ってから再度ご確認ください。'],
    approved: ['閲覧が承認されています', 'このアカウントで記事を読めます。'],
    denied: ['申請は承認されませんでした', 'このアカウントでは記事を閲覧できません。'],
    revoked: ['閲覧の承認が取り消されました', 'このアカウントでは現在、記事を閲覧できません。'],
  }[status];
  return page(title, `<p>${message}</p>${account}
    ${status === 'approved' ? '<a class="primary" href="/">記事一覧へ</a>' : '<a href="/request/">最新の状態を確認する</a>'}`);
}
