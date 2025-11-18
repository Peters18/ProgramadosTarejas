require('dotenv').config();

const DatabaseService = require('../src/services/databaseService');

(async () => {
  try {
    console.log('>> Ejecutando carga de procedimientos almacenados...');
    await DatabaseService.initializeProcedures();
    console.log('>> Procedimientos almacenados cargados correctamente ✅');
  } catch (error) {
    console.error('>> Error cargando procedimientos almacenados ❌');
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    try {
      await DatabaseService.close();
    } catch (closeError) {
      console.error('>> Error cerrando conexión a base de datos:', closeError.message);
    }
  }
})();

