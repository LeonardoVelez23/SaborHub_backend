import { describe, expect, it, vi } from 'vitest';
import { comprobarAlmacen, extraerRutaDeUrl } from '../../src/services/almacen/almacenImagenes.js';
import { crearAlmacenSupabase, ErrorAlmacen } from '../../src/services/almacen/supabaseStorage.js';
import { crearProductoImagenService, MAX_BYTES_IMAGEN_PRODUCTO } from '../../src/services/productoImagenService.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);

const SUCURSALES = [
  { id: 10, restaurante_id: 3 },
  { id: 11, restaurante_id: 3 },
  { id: 20, restaurante_id: 9 }
];

const enAlcance = (sucursalId, alcance) => {
  if (!alcance || alcance.nivel === 'plataforma') return true;
  if (alcance.nivel === 'sucursal') return sucursalId === alcance.sucursalId;
  if (alcance.nivel === 'restaurante') {
    return SUCURSALES.find((s) => s.id === sucursalId)?.restaurante_id === alcance.restauranteId;
  }
  return false;
};

const CAJERO_S10 = { id: 7, rol: 'cajero', nivel: 'sucursal', restaurante_id: 3, sucursal_id: 10 };
const ADMIN_R3 = { id: 2, rol: 'admin', nivel: 'restaurante', restaurante_id: 3, sucursal_id: null };

const armar = ({
  configurado = true,
  imagenInicial = null,
  borrarError = null,
  subirError = null,
  actualizarError = null,
  timestamp = 1700000000000
} = {}) => {
  const objetos = new Map();
  if (imagenInicial) {
    const rutaInicial = extraerRutaDeUrl(imagenInicial);
    if (rutaInicial) objetos.set(rutaInicial, Buffer.from('vieja'));
  }

  const almacen = {
    configurado: vi.fn(() => configurado),
    subir: vi.fn(async ({ ruta, contenido, tipo }) => {
      if (subirError) throw subirError;
      objetos.set(ruta, { contenido, tipo });
      return `https://cdn.test/storage/v1/object/public/productos/${ruta}`;
    }),
    borrar: vi.fn(async (ruta) => {
      if (borrarError) throw borrarError;
      objetos.delete(ruta);
    })
  };

  const filas = [
    { id: 5, sucursal_id: 10, codigo: 'P005', nombre: 'Seco', imagen_codigo: 'seco', imagen_url: imagenInicial },
    { id: 6, sucursal_id: 11, codigo: 'P006', nombre: 'Sopa', imagen_codigo: null, imagen_url: null },
    { id: 7, sucursal_id: 20, codigo: 'P007', nombre: 'Ajeno', imagen_codigo: null, imagen_url: null }
  ];

  const productos = {
    filas,
    buscar: vi.fn(async (id, alcance) => filas.find((f) => f.id === Number(id) && enAlcance(f.sucursal_id, alcance)) ?? null),
    buscarConCategoria: vi.fn(async (id) => filas.find((f) => f.id === Number(id)) ?? null),
    actualizar: vi.fn(async (fila, datos) => {
      if (actualizarError) throw actualizarError;
      return Object.assign(fila, datos);
    })
  };

  const sucursales = {
    buscar: vi.fn(async (id, alcance) => SUCURSALES.find((s) => s.id === Number(id) && enAlcance(s.id, alcance)) ?? null)
  };

  const avisos = { sucursal: vi.fn(), restaurante: vi.fn() };
  const registro = { error: vi.fn(), warn: vi.fn() };
  let reloj = timestamp;

  const servicio = crearProductoImagenService({
    almacen,
    productos,
    sucursales,
    avisos,
    ahora: () => reloj++,
    registro
  });

  return { servicio, almacen, productos, sucursales, avisos, registro, objetos };
};

describe('Contrato AlmacenImagenes', () => {
  it('rechaza un almacén incompleto al construir el servicio', () => {
    expect(() => comprobarAlmacen({})).toThrow('AlmacenImagenes');
    expect(() => comprobarAlmacen({ configurado: () => true, subir: async () => '' })).toThrow(/borrar/);
    expect(() => crearProductoImagenService({ almacen: { configurado: () => true } })).toThrow('AlmacenImagenes');
  });

  it('extrae la ruta relativa desde URLs públicas de Supabase o genéricas', () => {
    expect(
      extraerRutaDeUrl('https://abc.supabase.co/storage/v1/object/public/productos/restaurante_1/sucursal_2/producto_3-999.webp')
    ).toBe('restaurante_1/sucursal_2/producto_3-999.webp');
    expect(extraerRutaDeUrl('https://cdn.test/restaurante_1/sucursal_2/producto_3-999.jpg')).toBe(
      'restaurante_1/sucursal_2/producto_3-999.jpg'
    );
    expect(extraerRutaDeUrl('no-es-url')).toBeNull();
  });
});

describe('Servicio de imágenes de producto (con almacén falso)', () => {
  it.each([
    ['JPEG', JPEG, 'image/jpeg', 'jpg'],
    ['PNG', PNG, 'image/png', 'png'],
    ['WebP', WEBP, 'image/webp', 'webp']
  ])('sube %s, guarda ruta restaurante/sucursal/producto-timestamp, actualiza imagen_url y avisa al catálogo', async (_, bytes, tipo, ext) => {
    const { servicio, almacen, productos, avisos } = armar({ timestamp: 1700000000123 });

    const actualizado = await servicio.subir(5, CAJERO_S10, { imagen: bytes.toString('base64'), tipo });

    const rutaEsperada = `restaurante_3/sucursal_10/producto_5-1700000000123.${ext}`;
    expect(almacen.subir).toHaveBeenCalledWith({ ruta: rutaEsperada, contenido: bytes, tipo });
    expect(actualizado.imagen_url).toBe(`https://cdn.test/storage/v1/object/public/productos/${rutaEsperada}`);
    expect(actualizado.imagen_codigo).toBe('seco');
    expect(productos.filas[0].imagen_url).toBe(actualizado.imagen_url);
    expect(avisos.sucursal).toHaveBeenCalledWith(10);
  });

  it('permite omitir el campo tipo y lo detecta por firma de bytes', async () => {
    const { servicio, almacen } = armar();

    await servicio.subir(5, CAJERO_S10, { imagen: PNG.toString('base64') });

    expect(almacen.subir).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: 'image/png', ruta: expect.stringMatching(/\.png$/) })
    );
  });

  it('rechaza tipo inválido, base64 inválido o tipo que no coincide con los bytes (400)', async () => {
    const { servicio, almacen, avisos } = armar();

    await expect(servicio.subir(5, CAJERO_S10, { imagen: 'no-base64!' })).rejects.toMatchObject({ status: 400 });
    await expect(
      servicio.subir(5, CAJERO_S10, { imagen: Buffer.from('<svg></svg>').toString('base64') })
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      servicio.subir(5, CAJERO_S10, { imagen: JPEG.toString('base64'), tipo: 'image/gif' })
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      servicio.subir(5, CAJERO_S10, { imagen: JPEG.toString('base64'), tipo: 'image/png' })
    ).rejects.toMatchObject({ status: 400 });

    expect(almacen.subir).not.toHaveBeenCalled();
    expect(avisos.sucursal).not.toHaveBeenCalled();
  });

  it('rechaza imágenes mayores a 1 MB tras decodificar (413)', async () => {
    const { servicio, almacen, avisos } = armar();
    const grande = Buffer.concat([JPEG, Buffer.alloc(MAX_BYTES_IMAGEN_PRODUCTO - JPEG.length + 1)]);

    await expect(servicio.subir(5, CAJERO_S10, { imagen: grande.toString('base64') })).rejects.toMatchObject({
      status: 413,
      message: expect.stringContaining('1 MB')
    });
    expect(almacen.subir).not.toHaveBeenCalled();
    expect(avisos.sucursal).not.toHaveBeenCalled();
  });

  it('responde 503 con mensaje claro cuando el almacén no está configurado', async () => {
    const { servicio, almacen, productos } = armar({ configurado: false });

    await expect(servicio.subir(5, CAJERO_S10, { imagen: JPEG.toString('base64') })).rejects.toMatchObject({
      status: 503,
      message: expect.stringMatching(/no está configurado/i)
    });
    expect(almacen.subir).not.toHaveBeenCalled();
    expect(productos.buscar).not.toHaveBeenCalled();
  });

  it('respeta el alcance de sucursal y restaurante (404 fuera de alcance)', async () => {
    const { servicio, almacen } = armar();

    // Producto 6 es de sucursal 11: cajero de sucursal 10 recibe 404.
    await expect(servicio.subir(6, CAJERO_S10, { imagen: JPEG.toString('base64') })).rejects.toMatchObject({ status: 404 });
    await expect(servicio.eliminar(6, CAJERO_S10)).rejects.toMatchObject({ status: 404 });

    // Admin de restaurante 3 puede subir en sucursal 11, pero no en restaurante 9 (producto 7).
    const ok = await servicio.subir(6, ADMIN_R3, { imagen: JPEG.toString('base64') });
    expect(ok.imagen_url).toContain('restaurante_3/sucursal_11/producto_6-');
    await expect(servicio.subir(7, ADMIN_R3, { imagen: JPEG.toString('base64') })).rejects.toMatchObject({ status: 404 });
    expect(almacen.subir).toHaveBeenCalledTimes(1);
  });

  it('al reemplazar la imagen borra la anterior del almacén', async () => {
    const viejaRuta = 'restaurante_3/sucursal_10/producto_5-1699999999999.jpg';
    const viejaUrl = `https://cdn.test/storage/v1/object/public/productos/${viejaRuta}`;
    const { servicio, almacen, avisos } = armar({ imagenInicial: viejaUrl, timestamp: 1700000000500 });

    const res = await servicio.subir(5, CAJERO_S10, { imagen: PNG.toString('base64') });

    expect(res.imagen_url).toContain('producto_5-1700000000500.png');
    expect(almacen.borrar).toHaveBeenCalledWith(viejaRuta);
    expect(avisos.sucursal).toHaveBeenCalledWith(10);
  });

  it('si falla el borrado de la imagen anterior, solo se registra y la subida sigue siendo exitosa', async () => {
    const viejaRuta = 'restaurante_3/sucursal_10/producto_5-1699999999999.jpg';
    const viejaUrl = `https://cdn.test/storage/v1/object/public/productos/${viejaRuta}`;
    const { servicio, almacen, registro, avisos } = armar({
      imagenInicial: viejaUrl,
      borrarError: new Error('Storage temporalmente caído')
    });

    const res = await servicio.subir(5, CAJERO_S10, { imagen: PNG.toString('base64') });

    expect(res.imagen_url).toContain('.png');
    expect(almacen.borrar).toHaveBeenCalledWith(viejaRuta);
    expect(registro.error).toHaveBeenCalledWith(expect.stringContaining(viejaRuta), 'Storage temporalmente caído');
    expect(avisos.sucursal).toHaveBeenCalledWith(10);
  });

  it('si falla la subida al almacén responde 502 sin tocar BD ni avisar al catálogo', async () => {
    const { servicio, productos, avisos, registro } = armar({ subirError: new Error('Timeout') });

    await expect(servicio.subir(5, CAJERO_S10, { imagen: JPEG.toString('base64') })).rejects.toMatchObject({ status: 502 });
    expect(productos.actualizar).not.toHaveBeenCalled();
    expect(avisos.sucursal).not.toHaveBeenCalled();
    expect(registro.error).toHaveBeenCalled();
  });

  it('si falla actualizar la BD tras subir, intenta limpiar el archivo subido y no avisa', async () => {
    const { servicio, almacen, avisos } = armar({ actualizarError: new Error('BD caída'), timestamp: 1700000000777 });

    await expect(servicio.subir(5, CAJERO_S10, { imagen: JPEG.toString('base64') })).rejects.toThrow('BD caída');
    expect(almacen.borrar).toHaveBeenCalledWith('restaurante_3/sucursal_10/producto_5-1700000000777.jpg');
    expect(avisos.sucursal).not.toHaveBeenCalled();
  });

  it('eliminar quita imagen_url, borra el objeto del almacén y dispara el aviso de catálogo', async () => {
    const ruta = 'restaurante_3/sucursal_10/producto_5-1699999999999.webp';
    const url = `https://cdn.test/storage/v1/object/public/productos/${ruta}`;
    const { servicio, almacen, productos, avisos } = armar({ imagenInicial: url });

    const res = await servicio.eliminar(5, CAJERO_S10);

    expect(res.imagen_url).toBeNull();
    expect(productos.filas[0].imagen_url).toBeNull();
    expect(almacen.borrar).toHaveBeenCalledWith(ruta);
    expect(avisos.sucursal).toHaveBeenCalledWith(10);
  });

  it('eliminar es idempotente si el producto no tenía imagen y tolera fallo al borrar en el almacén', async () => {
    const sinFoto = armar({ imagenInicial: null });
    const resSinFoto = await sinFoto.servicio.eliminar(5, CAJERO_S10);
    expect(resSinFoto.imagen_url).toBeNull();
    expect(sinFoto.almacen.borrar).not.toHaveBeenCalled();
    expect(sinFoto.avisos.sucursal).not.toHaveBeenCalled();

    const ruta = 'restaurante_3/sucursal_10/producto_5-1699999999999.jpg';
    const conFallo = armar({
      imagenInicial: `https://cdn.test/storage/v1/object/public/productos/${ruta}`,
      borrarError: new Error('500')
    });
    const res = await conFallo.servicio.eliminar(5, CAJERO_S10);
    expect(res.imagen_url).toBeNull();
    expect(conFallo.registro.error).toHaveBeenCalled();
    expect(conFallo.avisos.sucursal).toHaveBeenCalledWith(10);
  });
});

describe('Almacén Supabase Storage vía REST (fetch simulado)', () => {
  const ajustes = () => ({
    url: 'https://demo.supabase.co/',
    serviceRoleKey: 'srk_secreta',
    bucketProductos: 'productos'
  });

  it('configurado() requiere URL y serviceRoleKey; usa bucket productos por defecto', () => {
    expect(crearAlmacenSupabase({ url: '', serviceRoleKey: 'k', bucketProductos: 'productos' }).configurado()).toBe(false);
    expect(crearAlmacenSupabase({ url: 'https://x.supabase.co', serviceRoleKey: '', bucketProductos: 'productos' }).configurado()).toBe(false);
    expect(crearAlmacenSupabase({ url: 'https://x.supabase.co', serviceRoleKey: 'k' }).configurado()).toBe(true);
  });

  it('subir envía POST a /storage/v1/object/<bucket>/<ruta> y devuelve la URL pública', async () => {
    const llamar = vi.fn(async () => new Response(JSON.stringify({ Key: 'productos/r' }), { status: 200 }));
    const almacen = crearAlmacenSupabase(ajustes(), { fetch: llamar });

    const url = await almacen.subir({
      ruta: 'restaurante_1/sucursal_2/producto_3-123.webp',
      contenido: WEBP,
      tipo: 'image/webp'
    });

    expect(url).toBe(
      'https://demo.supabase.co/storage/v1/object/public/productos/restaurante_1/sucursal_2/producto_3-123.webp'
    );
    expect(llamar).toHaveBeenCalledWith(
      'https://demo.supabase.co/storage/v1/object/productos/restaurante_1/sucursal_2/producto_3-123.webp',
      expect.objectContaining({
        method: 'POST',
        headers: {
          apikey: 'srk_secreta',
          'Content-Type': 'image/webp',
          'x-upsert': 'true'
        },
        body: WEBP
      })
    );
  });

  it('borrar envía DELETE, ignora 404 y lanza ErrorAlmacen en otros errores HTTP', async () => {
    const llamar = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(new Response('forbidden', { status: 403 }));
    const almacen = crearAlmacenSupabase(ajustes(), { fetch: llamar });

    await almacen.borrar('restaurante_1/sucursal_2/producto_3-123.webp');
    await almacen.borrar('restaurante_1/sucursal_2/producto_3-123.webp');
    await expect(almacen.borrar('restaurante_1/sucursal_2/producto_3-123.webp')).rejects.toThrow(ErrorAlmacen);

    expect(llamar).toHaveBeenNthCalledWith(
      1,
      'https://demo.supabase.co/storage/v1/object/productos/restaurante_1/sucursal_2/producto_3-123.webp',
      expect.objectContaining({
        method: 'DELETE',
        headers: { apikey: 'srk_secreta' }
      })
    );
  });

  it('con una clave antigua (JWT service_role) envía también Authorization Bearer', async () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.firma';
    const llamar = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const almacen = crearAlmacenSupabase({ ...ajustes(), serviceRoleKey: jwt }, { fetch: llamar });

    await almacen.borrar('restaurante_1/sucursal_2/producto_3-123.webp');

    expect(llamar).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ headers: { Authorization: `Bearer ${jwt}`, apikey: jwt } })
    );
  });

  it('rutaDeUrl solo reconoce URLs del bucket configurado', () => {
    const almacen = crearAlmacenSupabase(ajustes());
    expect(
      almacen.rutaDeUrl(
        'https://demo.supabase.co/storage/v1/object/public/productos/restaurante_1/sucursal_2/producto_3-123.jpg'
      )
    ).toBe('restaurante_1/sucursal_2/producto_3-123.jpg');
    expect(almacen.rutaDeUrl('https://otro.supabase.co/storage/v1/object/public/productos/x.jpg')).toBeNull();
  });
});
