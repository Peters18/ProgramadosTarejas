<?php
$serverName = "192.168.10.7"; // Nombre del servidor SQL
$connectionOptions = array(
    "Database" => "PIPSA",
    "Uid" => "sa", // Usuario SQL Server
    "PWD" => "Kronos67421" // Contraseña
);

// Conectar al servidor
$conn = sqlsrv_connect($serverName, $connectionOptions);

// Verificar conexión
if ($conn === false) {
    die(print_r(sqlsrv_errors(), true));
}

echo "Conexión exitosa a SQL Server.";
?>