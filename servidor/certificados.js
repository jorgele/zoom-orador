// Certificados para el HTTPS de la red local.
//  - Autoridad propia de esta PC (10 años): se instala una vez en cada dispositivo del orador.
//  - Certificado del servidor firmado por esa autoridad (800 días: iPhone/iPad no aceptan
//    más de 825). Se renueva solo si cambia la IP o se acerca el vencimiento.
// Incluye los campos estándar que esperan Android/Chrome/iOS (SKI, AKI, uso de clave, SAN).
import crypto from 'node:crypto';
import os from 'node:os';
import * as x509 from '@peculiar/x509';
import { enPrivado, registro } from './programa.js';
import { leerJSON, guardarJSON } from './archivos.js';
import { enDias } from './util.js';
import { ipsLocales } from './red.js';

const { subtle } = crypto.webcrypto;
x509.cryptoProvider.set(crypto.webcrypto);

const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', publicExponent: new Uint8Array([1, 0, 1]), modulusLength: 2048 };
const serie = () => '01' + crypto.randomBytes(15).toString('hex'); // positivo, 16 bytes
// Vale desde ayer: así no falla si el reloj del dispositivo va un poco atrasado
const desde = () => enDias(-1);

async function clavePem(privada) {
  const der = Buffer.from(await subtle.exportKey('pkcs8', privada));
  return `-----BEGIN PRIVATE KEY-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
}
async function importarClave(pem) {
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  return subtle.importKey('pkcs8', der, ALG, true, ['sign']);
}

// Restricción de nombres (RFC 5280, extensión 2.5.29.30): la autoridad SOLO puede respaldar
// direcciones privadas de red local y "localhost". Aunque alguien robara su clave privada, no
// podría usarla para hacerse pasar por ningún sitio de internet ante los teléfonos que la confían.
const PERMITIDOS_IP = [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8]];
function tlv(tag, contenido) {
  const n = contenido.length;
  const largo = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...largo]), contenido]);
}
function restriccionDeNombres() {
  const mascara = bits => Array.from({ length: 4 }, (_, i) => (0xff << (8 - Math.max(0, Math.min(8, bits - i * 8)))) & 0xff);
  const subarboles = [
    ...PERMITIDOS_IP.map(([ip, bits]) => tlv(0x30, tlv(0x87, Buffer.from([...ip.split('.').map(Number), ...mascara(bits)])))),
    tlv(0x30, tlv(0x82, Buffer.from('localhost', 'ascii'))),
  ];
  const valor = tlv(0x30, tlv(0xa0, Buffer.concat(subarboles))); // NameConstraints { permittedSubtrees [0] }
  return new x509.Extension('2.5.29.30', true, valor);
}

async function crearAutoridad() {
  const claves = await subtle.generateKey(ALG, true, ['sign', 'verify']);
  const vence = enDias(3650);
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: serie(),
    name: `CN=Zoom Orador - ${os.hostname().replace(/[,=+<>#;"\\]/g, '')}, O=Zoom Orador (local)`,
    notBefore: desde(), notAfter: vence,
    signingAlgorithm: ALG, keys: claves,
    extensions: [
      new x509.BasicConstraintsExtension(true, 0, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
      await x509.SubjectKeyIdentifierExtension.create(claves.publicKey),
      restriccionDeNombres(),
    ],
  });
  return { cert: cert.toString('pem'), key: await clavePem(claves.privateKey), vence: vence.toISOString() };
}

async function crearCertServidor(ca, ips) {
  const caCert = new x509.X509Certificate(ca.cert);
  const caClave = await importarClave(ca.key);
  const claves = await subtle.generateKey(ALG, true, ['sign', 'verify']);
  const vence = enDias(800);
  const cert = await x509.X509CertificateGenerator.create({
    serialNumber: serie(),
    subject: `CN=${ips[0] || 'localhost'}`,
    issuer: caCert.subject,
    notBefore: desde(), notAfter: vence,
    signingAlgorithm: ALG, publicKey: claves.publicKey, signingKey: caClave,
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature | x509.KeyUsageFlags.keyEncipherment, true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),
      new x509.SubjectAlternativeNameExtension([
        { type: 'dns', value: 'localhost' }, { type: 'ip', value: '127.0.0.1' },
        ...ips.map(ip => ({ type: 'ip', value: ip })),
      ]),
      await x509.SubjectKeyIdentifierExtension.create(claves.publicKey),
      await x509.AuthorityKeyIdentifierExtension.create(caCert.publicKey),
    ],
  });
  return { ips, cert: cert.toString('pem'), key: await clavePem(claves.privateKey), vence: vence.toISOString() };
}

// ---- El certificado de esta PC: el guardado, o uno nuevo si hace falta ----
const VERSION_CERT = 3; // subir si cambia la forma de generar los certificados (3: autoridad restringida a la red privada)
const vigente = c => c && new Date(c.vence) > enDias(30);

export let certificado; // { key, cert, autoridad, huella }
export async function cargarCertificado() {
  const archivo = enPrivado('certificado.json');
  const ips = ipsLocales();
  let datos = leerJSON(archivo, registro) || {}; // {}: se crea
  let cambio = false;
  if (datos.version !== VERSION_CERT || !vigente(datos.ca)) {
    datos = { version: VERSION_CERT, ca: await crearAutoridad() };
    cambio = true;
  }
  if (!vigente(datos.servidor) || !ips.every(ip => datos.servidor.ips.includes(ip))) {
    datos.servidor = await crearCertServidor(datos.ca, ips);
    cambio = true;
  }
  if (cambio) guardarJSON(archivo, datos, registro);

  certificado = {
    key: datos.servidor.key,
    cert: datos.servidor.cert.trim() + '\n' + datos.ca.cert.trim() + '\n', // servidor + autoridad
    autoridad: datos.ca.cert,
    // Huella SHA-256 de la autoridad: la misma que muestra el dispositivo al instalarla
    huella: new crypto.X509Certificate(datos.ca.cert).fingerprint256,
  };
}
