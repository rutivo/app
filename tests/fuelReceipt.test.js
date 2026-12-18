import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFuelReceipt } from '../js/fuelReceipt.js';

test('ticket típico de Repsol', () => {
  const t = `REPSOL
E.S. AVDA ANDALUCIA
CIF B12345678
FECHA: 18/11/2026 10:42
SURTIDOR 3
DIESEL E+
LITROS 34,21 L
PRECIO 1,459 EUR/L
BASE IMPONIBLE 41,25
IVA 21% 8,66
TOTAL 49,91 EUR
TARJETA`;
  assert.deepEqual(parseFuelReceipt(t), { amount: 49.91, liters: 34.21, station: 'Repsol', date: '2026-11-18', fuel: 'diesel' });
});

test('ticket con importe y litros en otro formato', () => {
  const t = `Cepsa Estacion de Servicio
18-11-26
Gasoleo A   30.10 L
IMPORTE A PAGAR: 45,15 €`;
  assert.deepEqual(parseFuelReceipt(t), { amount: 45.15, liters: 30.1, station: 'Cepsa', date: '2026-11-18', fuel: 'diesel' });
});

test('sin línea de total usa el mayor importe en euros', () => {
  const r = parseFuelReceipt('Gasolinera\n12,00 €\n55,30 €\n');
  assert.equal(r.amount, 55.3);
  assert.equal(r.station, '');
});

test('texto vacío no falla', () => {
  assert.deepEqual(parseFuelReceipt(''), { amount: null, liters: null, station: '', date: '', fuel: '' });
});

test('combustible del ticket: diésel o gasolina (y nada si no lo pone)', () => {
  assert.equal(parseFuelReceipt('REPSOL\nDIESEL e+ 10\n32,50 L\nTOTAL 49,40 €').fuel, 'diesel');
  assert.equal(parseFuelReceipt('CEPSA\nGASOLEO A\nTOTAL 60,00').fuel, 'diesel');
  assert.equal(parseFuelReceipt('PLENOIL\nGASOIL\nTOTAL 40,00').fuel, 'diesel');
  assert.equal(parseFuelReceipt('BP\nSIN PLOMO 95\nTOTAL 55,00').fuel, 'gasolina');
  assert.equal(parseFuelReceipt('SHELL\nSP95 E10\nTOTAL 55,00').fuel, 'gasolina');
  assert.equal(parseFuelReceipt('GALP\nTOTAL 55,00').fuel, '');
});

test('GLP (autogás) y carga eléctrica (con sus kWh)', () => {
  assert.equal(parseFuelReceipt('REPSOL\nAUTOGAS GLP\n40,10 L\nTOTAL 38,50 €').fuel, 'glp');
  const ev = parseFuelReceipt('IBERDROLA\nRECARGA VEHICULO ELECTRICO\nENERGIA 32,40 kWh\nTOTAL 14,26 €');
  assert.deepEqual([ev.fuel, ev.liters, ev.amount], ['electrica', 32.4, 14.26]);
});

test('litros con 3 decimales (lo normal en los surtidores) y sin confundirlos con el precio por litro', () => {
  const t = `E.S. LOS ALAMOS S.L.
C/ Real 3, Malaga
NIF B29000000
DIESEL E+   32,456 L   1,459 €/L
TOTAL 47,35 €`;
  const r = parseFuelReceipt(t);
  assert.deepEqual([r.amount, r.liters, r.station, r.fuel], [47.35, 32.456, 'E.S. Los Alamos', 'diesel']);
  assert.equal(parseFuelReceipt('PRECIO 1,459 EUR/L\nLitros: 25,300\nTOTAL 36,91').liters, 25.3);
  assert.equal(parseFuelReceipt('CANTIDAD (L) 40,12\nTOTAL 60,00').liters, 40.12);
  assert.equal(parseFuelReceipt('GASOLEO A 30,000 LTS\nTOTAL 45,00').liters, 30);
});

test('sin «L» escrita: litros = importe ÷ precio por litro', () => {
  assert.equal(parseFuelReceipt('GASOLEO A\n32,456 x 1,459\nTOTAL 47,35').liters, 32.456); // el número que cuadra
  assert.equal(parseFuelReceipt('Sin plomo 95\nPrecio 1,529 EUR/L\nTOTAL 40,00 EUR').liters, 26.16); // calculado
  assert.equal(parseFuelReceipt('TOTAL 40,00 EUR').liters, null); // sin precio, no se inventa
});

test('gasolinera que no es de una marca conocida: se toma su nombre del ticket', () => {
  assert.equal(parseFuelReceipt('ESTACION DE SERVICIO EL PINAR\nNIF B29000000\nTOTAL 40,00').station, 'Estacion de Servicio El Pinar');
  assert.equal(parseFuelReceipt('FACTURA SIMPLIFICADA\nCARBURANTES DEL SUR SL\nC/ Mar 2\nTOTAL 40,00').station, 'Carburantes del Sur');
  assert.equal(parseFuelReceipt('Plenergy Torremolinos\nTOTAL 30,00').station, 'Plenergy');
  assert.equal(parseFuelReceipt('Gasolinera\n12,00 €').station, ''); // la palabra sola no es un nombre
});

test('los datos del cliente de una factura (su nombre) nunca se toman por la gasolinera', () => {
  assert.equal(parseFuelReceipt('Nombre Juan Perez Ruiz\nNIF 12345678Z\nTOTAL 53,50 €').station, '');
  assert.equal(parseFuelReceipt('CARBURANTES DEL SUR S.L.\nDATOS DEL CLIENTE\nNombre: Juan Perez\nTOTAL 53,50').station, 'Carburantes del Sur');
  assert.equal(parseFuelReceipt('FACTURA\nCLIENTE: TAXI COSTA\nSIN PLOMO 95  34,99  1,529  53,50\nTOTAL 53,50').liters, 34.99);
});

test('factura de gasolinera con columnas (Und., PVP con 4 decimales, «S.P. 95») y la empresa debajo de los datos del cliente', () => {
  const t = `Factura
NIF/CIF:  12345678Z
NOMBRE :  JUAN
PEREZ RUIZ
GASOLINERAS DEL VALLE 2000, S.L.
B29000000
FECHA:  18/12/2026  PROVINCIA  MALAGA
FACTURA:  T  47,022  MATRÍCULA  0000 XXX  KMS:
CLIENTE:  0
Codigo  Descripción  Ticket  Fecha  Und.  PVP  Base Imp.  Cuota IVA  Total
G95  S.P. 95  620,025  18/12/2026  40.38  1.3250  44.21 €  9.29 €  53.50 €
TOTAL:  53.50 €`;
  assert.deepEqual(parseFuelReceipt(t), { amount: 53.5, liters: 40.38, station: 'Gasolineras del Valle 2000', date: '2026-12-18', fuel: 'gasolina' });
});

test('la marca de la gasolinera también se reconoce en su correo (p. ej. Gueroil)', () => {
  assert.equal(parseFuelReceipt('EMPRESA EJEMPLO 2000, S.L.\ninfo.gueroil@correo.es\nTOTAL 53,50 €').station, 'Gueroil');
});
