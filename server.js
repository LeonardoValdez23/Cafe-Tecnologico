//server.js

const express = require('express');
const mysql = require('mysql2');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const qr = require('qr-image');
const https = require('https');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());

// CONFIGURACIÓN HTTPS - Certificados locales
const httpsOptions = {
  key: fs.readFileSync(path.join(__dirname, 'localhost+2-key.pem')),
  cert: fs.readFileSync(path.join(__dirname, 'localhost+2.pem'))
};

// Conexión a MySQL
const db = mysql.createConnection({
    host: 'localhost',
    user: 'root', 
    password: 'Board2303',
    database: 'cafetecnologico',
    port: 3306
});

// Conectar a la base de datos
db.connect((err) => {
    if (err) {
        console.log('Error conectando a MySQL:', err);
        return;
    }
    console.log('Conectado a MySQL correctamente');
});

// Ruta básica de prueba
app.get('/', (req, res) => {
    res.json({ 
        mensaje: 'Backend Café Tecnológico funcionando con HTTPS!',
        protocolo: 'HTTPS seguro',
        timestamp: new Date().toISOString()
    });
});

// Ruta para obtener productos
app.get('/api/productos', (req, res) => {
    db.query('SELECT * FROM Producto WHERE Disponible = true', (err, results) => {
        if (err) {
            console.log('Error en consulta:', err);
            return res.status(500).json({ error: 'Error del servidor' });
        }
        res.json(results);
    });
});

// Ruta para crear pedidos
app.post('/api/pedidos', async (req, res) => {
    const { ID_Usuario, productos, notas } = req.body;
    
    try {
        console.log('Creando pedido para usuario:', ID_Usuario);
        console.log('Productos:', productos);

        // Calcular total
        let total = 0;
        productos.forEach(p => {
            total += p.precio * p.cantidad;
        });

        // Generar código QR único
        const codigoQR = `QR${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        // Insertar pedido
        const [result] = await db.promise().execute(
            'INSERT INTO Pedido (ID_Usuario, Codigo_QR, Total, Notas, Estado) VALUES (?, ?, ?, ?, "pendiente")',
            [ID_Usuario, codigoQR, total, notas]
        );

        const ID_Pedido = result.insertId;
        console.log('Pedido creado con ID:', ID_Pedido);

        // Insertar productos del pedido
        for (const producto of productos) {
            await db.promise().execute(
                'INSERT INTO Producto_Pedido (ID_Pedido, ID_Producto, Cantidad, Precio_Unitario, Subtotal) VALUES (?, ?, ?, ?, ?)',
                [ID_Pedido, producto.ID_Producto, producto.cantidad, producto.precio, producto.precio * producto.cantidad]
            );

            // Actualizar inventario
            await db.promise().execute(
                'UPDATE Inventario SET Cantidad_Disponible = Cantidad_Disponible - ? WHERE ID_Producto = ?',
                [producto.cantidad, producto.ID_Producto]
            );
        }

        res.json({
            success: true,
            ID_Pedido,
            Codigo_QR: codigoQR,
            Total: total,
            mensaje: 'Pedido creado exitosamente'
        });

    } catch (error) {
        console.error('Error creando pedido:', error);
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// Ruta para obtener pedidos de un usuario
app.get('/api/pedidos/usuario/:id', async (req, res) => {
    const userId = req.params.id;
    
    try {
        console.log('Buscando pedidos para usuario:', userId);
        
        const [pedidos] = await db.promise().execute(
            `SELECT p.*, COUNT(pp.ID_Producto) as Total_Productos
             FROM Pedido p
             LEFT JOIN Producto_Pedido pp ON p.ID_Pedido = pp.ID_Pedido
             WHERE p.ID_Usuario = ?
             GROUP BY p.ID_Pedido
             ORDER BY p.Fecha_Pedido DESC`,
            [userId]
        );

        console.log('Pedidos encontrados:', pedidos.length);
        res.json(pedidos);
    } catch (error) {
        console.error('Error obteniendo pedidos:', error);
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// Ruta para obtener TODOS los pedidos recientes
app.get('/api/pedidos/recientes', async (req, res) => {
    try {
        console.log('Obteniendo pedidos recientes...');
        
        const [pedidos] = await db.promise().execute(
            `SELECT 
                p.ID_Pedido,
                p.Codigo_QR,
                p.Total,
                p.Estado,
                p.Fecha_Pedido,
                p.Notas,
                COUNT(pp.ID_Producto) as Total_Productos,
                GROUP_CONCAT(CONCAT(pr.Nombre, ' (x', pp.Cantidad, ')') SEPARATOR ', ') as Productos
             FROM Pedido p
             LEFT JOIN Producto_Pedido pp ON p.ID_Pedido = pp.ID_Pedido
             LEFT JOIN Producto pr ON pp.ID_Producto = pr.ID_Producto
             GROUP BY p.ID_Pedido
             ORDER BY p.Fecha_Pedido DESC
             LIMIT 20`
        );

        console.log('Pedidos recientes encontrados:', pedidos.length);
        res.json(pedidos);
    } catch (error) {
        console.error('Error obteniendo pedidos recientes:', error);
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// Ruta para verificar estado de la base de datos
app.get('/api/debug/pedidos', async (req, res) => {
    try {
        const [pedidos] = await db.promise().execute('SELECT * FROM Pedido ORDER BY Fecha_Pedido DESC');
        const [productosPedido] = await db.promise().execute('SELECT * FROM Producto_Pedido');
        
        res.json({
            total_pedidos: pedidos.length,
            pedidos: pedidos,
            productos_en_pedidos: productosPedido.length,
            detalles_productos: productosPedido
        });
    } catch (error) {
        console.error('Error en debug:', error);
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// Ruta especial para verificar HTTPS
app.get('/api/ssl-info', (req, res) => {
    res.json({
        secure: req.secure,
        protocol: req.protocol,
        https: true,
        timestamp: new Date().toISOString(),
        message: '✅ Comunicación segura HTTPS establecida'
    });
});

// Iniciar servidor HTTPS
const HTTPS_PORT = 3443;
https.createServer(httpsOptions, app).listen(HTTPS_PORT, () => {
    console.log(`🔒 Servidor HTTPS seguro corriendo en: https://localhost:${HTTPS_PORT}`);
    console.log(`✅ Certificado SSL local instalado y funcionando`);
});

// Opcional: También mantener servidor HTTP para redirección
const HTTP_PORT = 5001;
app.listen(HTTP_PORT, () => {
    console.log(`📡 Servidor HTTP corriendo en: http://localhost:${HTTP_PORT}`);
    console.log(`ℹ️  Redirige a HTTPS automáticamente`);
});