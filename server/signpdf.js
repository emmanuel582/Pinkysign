import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import forge from 'node-forge';
import { PDFDocument } from 'pdf-lib';
import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { DATA_DIR } from './db.js';

const CERT_DIR = path.join(DATA_DIR, 'certs');
const DEFAULT_P12 = path.join(CERT_DIR, 'pink-signing.p12');
const DEFAULT_CER = path.join(CERT_DIR, 'pink-signing.cer');
const DEFAULT_PASS = 'pink-accounting-esign-2026';

let cachedIdentity = null;

function buildSelfIssuedP12() {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = crypto.randomBytes(16).toString('hex');
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60 * 60 * 1000);
  cert.validity.notAfter = new Date(now.getTime() + 5 * 365 * 24 * 60 * 60 * 1000);

  const attrs = [
    { name: 'commonName', value: 'Pink Accounting & Tax Solutions Pty Ltd' },
    { name: 'organizationName', value: 'Pink Accounting & Tax Solutions Pty Ltd' },
    { shortName: 'OU', value: 'Electronic Document Signing (ABN 51 682 301 891)' },
    { name: 'localityName', value: 'Brendale' },
    { shortName: 'ST', value: 'QLD' },
    { name: 'countryName', value: 'AU' },
    { name: 'emailAddress', value: 'admin@pinktax.com.au' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
    { name: 'extKeyUsage', emailProtection: true, codeSigning: true, '1.2.840.113583.1.1.5': true },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], DEFAULT_PASS, {
    algorithm: '3des',
    friendlyName: 'Pink Accounting Document Signing',
  });
  const p12Der = forge.asn1.toDer(p12Asn1).getBytes();
  const p12Buf = Buffer.from(p12Der, 'binary');
  const cerPem = forge.pki.certificateToPem(cert);

  fs.writeFileSync(DEFAULT_P12, p12Buf, { mode: 0o600 });
  fs.writeFileSync(DEFAULT_CER, cerPem, { mode: 0o644 });
  return { p12Buf, passphrase: DEFAULT_PASS, trustLevel: 'firm_self_issued', cerPem };
}

function inspectP12Metadata(p12Buf, passphrase) {
  const p12Der = forge.util.createBuffer(p12Buf.toString('binary'));
  const p12Asn1 = forge.asn1.fromDer(p12Der);
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, passphrase || '');
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const cert = certBags[0]?.cert;
  if (!cert) throw new Error('PKCS#12 file does not contain an X.509 certificate');

  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const fingerprintSha256 = crypto.createHash('sha256').update(Buffer.from(der, 'binary')).digest('hex');
  const getAttr = (list, name) => list.find((a) => a.name === name || a.shortName === name)?.value || '';
  const subjectCN = getAttr(cert.subject.attributes, 'commonName');
  const subjectO = getAttr(cert.subject.attributes, 'organizationName');
  const issuerCN = getAttr(cert.issuer.attributes, 'commonName');
  const issuerO = getAttr(cert.issuer.attributes, 'organizationName');
  const selfSigned = subjectCN === issuerCN && subjectO === issuerO;

  return {
    subjectCN,
    subjectO,
    issuerCN,
    issuerO,
    serialNumber: cert.serialNumber,
    notBefore: cert.validity.notBefore.toISOString(),
    notAfter: cert.validity.notAfter.toISOString(),
    fingerprintSha256,
    selfSigned,
    cerPem: forge.pki.certificateToPem(cert),
  };
}

export function getSigningIdentity() {
  if (cachedIdentity) return cachedIdentity;

  let p12Buf = null;
  let passphrase = process.env.PDF_SIGN_P12_PASSPHRASE || '';
  let trustLevel = 'firm_self_issued';

  if (process.env.PDF_SIGN_P12_B64) {
    p12Buf = Buffer.from(process.env.PDF_SIGN_P12_B64, 'base64');
    trustLevel = process.env.PDF_SIGN_CERT_TRUST_LEVEL || 'external_ca';
  } else if (process.env.PDF_SIGN_P12_PATH && fs.existsSync(process.env.PDF_SIGN_P12_PATH)) {
    p12Buf = fs.readFileSync(process.env.PDF_SIGN_P12_PATH);
    trustLevel = process.env.PDF_SIGN_CERT_TRUST_LEVEL || 'external_ca';
  } else if (fs.existsSync(DEFAULT_P12)) {
    p12Buf = fs.readFileSync(DEFAULT_P12);
    passphrase = DEFAULT_PASS;
    trustLevel = 'firm_self_issued';
  } else {
    const built = buildSelfIssuedP12();
    p12Buf = built.p12Buf;
    passphrase = built.passphrase;
    trustLevel = built.trustLevel;
  }

  const meta = inspectP12Metadata(p12Buf, passphrase);
  if (!meta.selfSigned && trustLevel === 'firm_self_issued') trustLevel = 'external_ca';

  cachedIdentity = { p12Buf, passphrase, trustLevel, ...meta };
  return cachedIdentity;
}

export function getSigningCertificateInfo() {
  const id = getSigningIdentity();
  return {
    subjectCN: id.subjectCN,
    subjectO: id.subjectO,
    issuerCN: id.issuerCN,
    issuerO: id.issuerO,
    serialNumber: id.serialNumber,
    notBefore: id.notBefore,
    notAfter: id.notAfter,
    fingerprintSha256: id.fingerprintSha256,
    selfSigned: id.selfSigned,
    trustLevel: id.trustLevel,
    algorithm: 'PKCS#7 Detached (RSA-2048 / SHA-256)',
    subFilter: 'adbe.pkcs7.detached',
    aatlUpgradeReady: true,
    tsaUrlConfigured: Boolean(process.env.PDF_TSA_URL),
  };
}

export function getPublicCertPem() {
  return getSigningIdentity().cerPem;
}

/**
 * Embeds a standards-based PKCS#7 detached PDF digital signature (/AcroForm Sig field,
 * /ByteRange, /SubFilter /adbe.pkcs7.detached) directly into a PDFDocument or Buffer.
 */
export async function signPdfDocument(pdfOrBuffer, {
  reason = 'Executed electronically via Pink Accounting & Tax Solutions Pty Ltd',
  contactInfo = 'admin@pinktax.com.au',
  name = 'Pink Accounting & Tax Solutions Pty Ltd',
  location = 'Brendale, QLD, Australia',
} = {}) {
  const pdfDoc = pdfOrBuffer instanceof PDFDocument
    ? pdfOrBuffer
    : await PDFDocument.load(pdfOrBuffer, { ignoreEncryption: true });

  pdflibAddPlaceholder({
    pdfDoc,
    reason,
    contactInfo,
    name,
    location,
    signatureLength: 8192,
  });

  // useObjectStreams: false is required so @signpdf can locate and fill /ByteRange cleanly
  const pdfWithPlaceholder = Buffer.from(await pdfDoc.save({ useObjectStreams: false }));
  const identity = getSigningIdentity();
  const signer = new P12Signer(identity.p12Buf, { passphrase: identity.passphrase });
  const signPdf = new SignPdf();
  const signedBuf = await signPdf.sign(pdfWithPlaceholder, signer);
  return Buffer.from(signedBuf);
}

/**
 * Independently verifies an embedded PKCS#7 /ByteRange digital signature inside ANY PDF buffer
 * without consulting any external database. Detects single-byte tampering and trailing appends.
 */
export function verifyEmbeddedPdfSignature(pdfBuf) {
  const buf = Buffer.isBuffer(pdfBuf) ? pdfBuf : Buffer.from(pdfBuf);
  const str = buf.toString('latin1');

  // Match /ByteRange [a b c d]
  const brMatches = [...str.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)];
  if (!brMatches.length) {
    return { present: false, valid: false, reason: 'No embedded PDF digital signature (/ByteRange) found.' };
  }

  // Verify the last (most recent) embedded signature
  const lastBr = brMatches[brMatches.length - 1];
  const [a, b, c, d] = [Number(lastBr[1]), Number(lastBr[2]), Number(lastBr[3]), Number(lastBr[4])];
  if (a < 0 || b <= 0 || c <= a + b || d <= 0 || c + d > buf.length) {
    return { present: true, valid: false, reason: 'Invalid /ByteRange offsets in PDF.' };
  }

  const coversWholeDocument = a === 0 && (c + d === buf.length || (buf.length - (c + d) <= 4 && buf.subarray(c + d).toString('latin1').trim() === ''));

  // Extract raw PKCS#7 hex payload between b and c (inside <...>)
  const gapStr = buf.subarray(a + b, c).toString('latin1');
  const hexMatch = /<([0-9A-Fa-f\s]+)>/.exec(gapStr);
  if (!hexMatch) {
    return { present: true, valid: false, reason: 'Embedded signature /Contents hex block not found.' };
  }

  // Strip trailing zero padding using exact ASN.1 DER outer SEQUENCE length
  let rawHex = hexMatch[1].replace(/\s+/g, '');
  let rawBytes = Buffer.from(rawHex, 'hex');
  if (rawBytes.length >= 4 && rawBytes[0] === 0x30) {
    const lenByte = rawBytes[1];
    let totalDerLen = null;
    if ((lenByte & 0x80) === 0) {
      totalDerLen = 2 + lenByte;
    } else {
      const numBytes = lenByte & 0x7f;
      if (numBytes >= 1 && numBytes <= 4 && rawBytes.length >= 2 + numBytes) {
        let lenVal = 0;
        for (let i = 0; i < numBytes; i++) lenVal = (lenVal << 8) | rawBytes[2 + i];
        totalDerLen = 2 + numBytes + lenVal;
      }
    }
    if (totalDerLen && totalDerLen <= rawBytes.length) {
      rawBytes = rawBytes.subarray(0, totalDerLen);
    }
  }

  // Parse DER ASN.1 PKCS#7 SignedData
  let p7;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(rawBytes.toString('binary')), { strict: false });
    p7 = forge.pkcs7.messageFromAsn1(asn1);
  } catch (e) {
    return { present: true, valid: false, reason: `Malformed PKCS#7 signature structure: ${e.message}` };
  }

  const cert = p7.certificates?.[0];
  const signerInfo = p7.rawCapture || {};
  if (!cert) {
    return { present: true, valid: false, reason: 'No signer X.509 certificate embedded inside PKCS#7 payload.' };
  }

  // Compute exact signed data bytes per PDF ISO 32000 /ByteRange spec
  const signedBytes = Buffer.concat([buf.subarray(a, a + b), buf.subarray(c, c + d)]);

  // Determine digest algorithm OID (SHA-256 = 2.16.840.1.101.3.4.2.1, SHA-1 = 1.3.14.3.2.26, SHA-384, SHA-512)
  const digestOid = signerInfo.digestAlgorithm ? forge.asn1.derToOid(signerInfo.digestAlgorithm) : '2.16.840.1.101.3.4.2.1';
  const algoMap = {
    '1.3.14.3.2.26': 'sha1',
    '2.16.840.1.101.3.4.2.1': 'sha256',
    '2.16.840.1.101.3.4.2.2': 'sha384',
    '2.16.840.1.101.3.4.2.3': 'sha512',
  };
  const hashAlgo = algoMap[digestOid] || 'sha256';
  const actualDigest = crypto.createHash(hashAlgo).update(signedBytes).digest();

  // Extract messageDigest and signingTime from authenticatedAttributes
  let embeddedDigest = null;
  let signingTime = null;
  const authAttrs = signerInfo.authenticatedAttributes || [];
  for (const attr of authAttrs) {
    const oidBytes = attr.value?.[0]?.value;
    if (!oidBytes) continue;
    const oid = forge.asn1.derToOid(oidBytes);
    if (oid === forge.pki.oids.messageDigest) {
      const val = attr.value?.[1]?.value?.[0]?.value;
      if (val) embeddedDigest = Buffer.from(val, 'binary');
    } else if (oid === forge.pki.oids.signingTime) {
      const val = attr.value?.[1]?.value?.[0]?.value;
      if (val) signingTime = String(val);
    }
  }

  const byteRangeIntact = embeddedDigest ? crypto.timingSafeEqual(actualDigest, embeddedDigest) : false;

  // Cryptographically verify RSA signature over DER(SET OF authenticatedAttributes)
  let cryptoValid = false;
  try {
    const attrsSet = forge.asn1.create(
      forge.asn1.Class.UNIVERSAL,
      forge.asn1.Type.SET,
      true,
      authAttrs
    );
    const attrsDer = Buffer.from(forge.asn1.toDer(attrsSet).getBytes(), 'binary');
    const sigBytes = Buffer.from(signerInfo.signature || '', 'binary');
    const pubPem = forge.pki.publicKeyToPem(cert.publicKey);
    const verifier = crypto.createVerify(hashAlgo.toUpperCase());
    verifier.update(attrsDer);
    cryptoValid = verifier.verify(pubPem, sigBytes);
  } catch {
    cryptoValid = false;
  }

  // Extract metadata from cert & signature dictionary
  const getAttr = (list, name) => list.find((x) => x.name === name || x.shortName === name)?.value || '';
  const subjectCN = getAttr(cert.subject.attributes, 'commonName');
  const subjectO = getAttr(cert.subject.attributes, 'organizationName');
  const issuerCN = getAttr(cert.issuer.attributes, 'commonName');
  const issuerO = getAttr(cert.issuer.attributes, 'organizationName');
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const fingerprintSha256 = crypto.createHash('sha256').update(Buffer.from(der, 'binary')).digest('hex');

  const sigContext = str.slice(Math.max(0, lastBr.index - 400), Math.min(str.length, lastBr.index + 800));
  const reasonMatch = /\/Reason\s*\(([^)]*)\)/.exec(sigContext);
  const locMatch = /\/Location\s*\(([^)]*)\)/.exec(sigContext);
  const subFilterMatch = /\/SubFilter\s*\/([A-Za-z0-9._-]+)/.exec(sigContext);

  const valid = byteRangeIntact && cryptoValid && coversWholeDocument;
  let failureReason = null;
  if (!byteRangeIntact) failureReason = 'Document bytes were altered after signing (ByteRange digest mismatch).';
  else if (!cryptoValid) failureReason = 'Cryptographic RSA signature failed verification against embedded certificate.';
  else if (!coversWholeDocument) failureReason = 'Incremental data was appended after the digital signature.';

  const firmIdentity = getSigningIdentity();
  const matchesFirmCert = fingerprintSha256 === firmIdentity.fingerprintSha256;

  return {
    present: true,
    valid,
    byteRangeIntact,
    signatureCryptographicallyValid: cryptoValid,
    coversWholeDocument,
    reason: failureReason,
    signatureCount: brMatches.length,
    subFilter: subFilterMatch?.[1] || 'adbe.pkcs7.detached',
    digestAlgorithm: hashAlgo.toUpperCase(),
    signer: {
      commonName: subjectCN,
      organization: subjectO,
      issuerCommonName: issuerCN,
      issuerOrganization: issuerO,
      serialNumber: cert.serialNumber,
      fingerprintSha256,
      notBefore: cert.validity.notBefore.toISOString(),
      notAfter: cert.validity.notAfter.toISOString(),
      selfSigned: subjectCN === issuerCN && subjectO === issuerO,
      matchesFirmCert,
    },
    signingTime,
    signatureReason: reasonMatch?.[1] || '',
    signatureLocation: locMatch?.[1] || '',
    byteRange: [a, b, c, d],
  };
}
