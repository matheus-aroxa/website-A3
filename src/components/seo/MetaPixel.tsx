// Meta Pixel da conta de anúncios da A3 (Pixel ID 30456008200750714).
// Só dispara no site de verdade e na máquina local: prévias da Vercel não entram nos números de anúncios
// (mesma regra de src/lib/coleta/ativa.ts).
const PIXEL_ID = '30456008200750714'

const codigo = `!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${PIXEL_ID}');
fbq('track', 'PageView');`

const ativo = process.env.VERCEL_ENV === 'production' || !process.env.VERCEL

// Dentro do <head> do layout raiz (o código do Meta, colado como ele é).
export function MetaPixelHead() {
  if (!ativo) return null
  return <script dangerouslySetInnerHTML={{ __html: codigo }} />
}

// Dentro do <body> do layout raiz: a versão sem JavaScript, do próprio Meta.
export function MetaPixelNoscript() {
  if (!ativo) return null
  return (
    <noscript>
      <img
        height="1"
        width="1"
        style={{ display: 'none' }}
        alt=""
        src={`https://www.facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1`}
      />
    </noscript>
  )
}
