import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import { escaparHtml } from '../utils/html.js';
import { ocultarCorreo } from '../utils/correo.js';

// Crear el transportador SMTP
const createTransporter = (config) => {
  return nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465, // true para 465, false para 587
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass
    }
  });
};

/**
 * Enviar correo de restablecimiento de contraseña
 * @param {string} to - Dirección de correo del destinatario
 * @param {string} otp - Código OTP de 6 dígitos para verificación
 * @param {string} nombre - Nombre del usuario
 */
export const crearEmailService = ({
  config,
  crearTransporter = createTransporter,
  // Se lee al enviar (no al crear) para poder simular la red en las pruebas.
  fetch = (...args) => globalThis.fetch(...args)
}) => ({
  enviarCodigo: async (to, otp, nombre) => {

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Código de verificación - SaborHub</title>
        <style>
          body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            background-color: #F6F4F0;
            color: #1C1917;
            margin: 0;
            padding: 0;
          }
          .container {
            max-width: 560px;
            margin: 40px auto;
            background-color: #FFFFFF;
            border-radius: 16px;
            overflow: hidden;
            box-shadow: 0 4px 20px rgba(28, 25, 23, 0.08);
            border: 1px solid #E2DDD5;
          }
          .header {
            background-color: #FFFFFF;
            border-top: 4px solid #C8431B;
            border-bottom: 1px solid #E2DDD5;
            padding: 32px 30px;
            text-align: center;
          }
          .header h1 {
            margin: 0;
            color: #1C1917;
            font-size: 22px;
            font-weight: 700;
            letter-spacing: 0.5px;
          }
          .header h1 span {
            color: #B33814;
          }
          .header p {
            margin: 6px 0 0;
            color: #57534E;
            font-size: 13px;
          }
          .body {
            padding: 36px 32px 28px;
            line-height: 1.7;
          }
          .body p {
            color: #57534E;
            font-size: 15px;
            margin-bottom: 18px;
          }
          .otp-box {
            background: #F6F4F0;
            border: 2px solid #1C1917;
            border-radius: 14px;
            padding: 28px 20px;
            text-align: center;
            margin: 28px 0;
          }
          .otp-label {
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 2px;
            color: #6B6660;
            margin-bottom: 12px;
          }
          .otp-code {
            font-size: 52px;
            font-weight: 800;
            letter-spacing: 14px;
            color: #1C1917;
            font-family: 'Courier New', monospace;
          }
          .otp-expiry {
            margin-top: 12px;
            font-size: 12px;
            color: #B33814;
            font-weight: 600;
          }
          .note {
            font-size: 13px;
            color: #57534E;
            margin-top: 20px;
            padding: 14px 16px;
            background-color: #F6F4F0;
            border-radius: 8px;
            border-left: 3px solid #C8431B;
          }
          .footer {
            background-color: #F6F4F0;
            padding: 18px 20px;
            text-align: center;
            font-size: 12px;
            color: #6B6660;
            border-top: 1px solid #E2DDD5;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>🍽️ Sabor<span>Hub</span></h1>
            <p>Restablecimiento de contraseña</p>
          </div>
          <div class="body">
            <p>Hola <strong style="color:#1C1917">${escaparHtml(nombre)}</strong>,</p>
            <p>Recibimos una solicitud para restablecer la contraseña de tu cuenta. Usa el siguiente código de verificación:</p>

            <div class="otp-box">
              <div class="otp-label">Tu código de verificación</div>
              <div class="otp-code">${otp}</div>
              <div class="otp-expiry">⏱ Válido por 15 minutos</div>
            </div>

            <p>Ingresa este código en la pantalla de recuperación de contraseña de <strong style="color:#1C1917">SaborHub</strong> junto con tu nueva contraseña.</p>

            <div class="note">
              🔒 Si tú no solicitaste este cambio, puedes ignorar este correo. Tu contraseña actual permanecerá sin cambios.
            </div>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} SaborHub · Plataforma de pedidos a restaurantes</p>
          </div>
        </div>
      </body>
      </html>
    `;

    // 1. Si existe una clave BREVO_API_KEY, enviar mediante la API REST v3 de Brevo
    if (config.brevoApiKey) {
      try {
        // Extraer nombre y correo del remitente desde config.emailFrom
        let senderEmail = process.env.BREVO_SENDER_EMAIL || 'admin@logrod.com';
        let senderName = 'SaborHub';

        if (config.emailFrom) {
          const match = config.emailFrom.match(/(?:"?([^"]*)"?\s)?<?([^>]+)>?/);
          if (match) {
            if (match[1]) senderName = match[1].trim();
            if (match[2]) senderEmail = match[2].trim();
          }
        }

        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'accept': 'application/json',
            'api-key': config.brevoApiKey,
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: [{ email: to, name: nombre }],
            subject: 'Restablecer tu contraseña - SaborHub',
            htmlContent: htmlContent
          })
        });

        const data = await response.json();
        if (response.ok) {
          console.log(`Correo de recuperación enviado exitosamente a ${ocultarCorreo(to)} vía Brevo API. ID: ${data.messageId}`);
          return { success: true, messageId: data.messageId };
        } else {
          console.warn('❌ Respuesta de error de Brevo API:', data);
          throw new Error(`Brevo API Error (${response.status}): ${data.message || JSON.stringify(data)}`);
        }
      } catch (brevoErr) {
        console.error('Error al conectar con la API de Brevo:', brevoErr);
        throw brevoErr;
      }
    }

    // 2. Si no hay BREVO_API_KEY ni SMTP_USER configurado, simulamos el envío en consola para desarrollo
    if (!config.smtpUser || !config.smtpPass) {
      console.log('\n------------------ [EMAIL DE PRUEBA (MODO SIMULADO)] ------------------');
      console.log(`Para: ${to}`);
      console.log(`Asunto: Restablecer tu contraseña - SaborHub`);
      console.log(`Código OTP: ${otp}`);
      console.log('-------------------------------------------------------------------------\n');
      return { success: true, simulated: true };
    }

    const transporter = crearTransporter(config);

    const mailOptions = {
      from: config.emailFrom,
      to,
      subject: 'Restablecer tu contraseña - SaborHub',
      html: htmlContent
    };

    const info = await transporter.sendMail(mailOptions);
    console.log(`Correo de recuperación enviado a ${ocultarCorreo(to)}. ID: ${info.messageId}`);
    return { success: true, messageId: info.messageId };
  }
});

/** El servicio con la configuración real; los demás módulos lo reciben inyectado. */
const porDefecto = crearEmailService({ config });

/** Compatibilidad: misma firma de siempre (to, otp, nombre). */
export const sendPasswordResetEmail = (to, otp, nombre) => porDefecto.enviarCodigo(to, otp, nombre);

