#!/bin/bash

# Создание базы данных k6 в InfluxDB
curl -i -XPOST http://localhost:8086/query --data-urlencode "q=CREATE DATABASE k6"

echo "База данных k6 создана в InfluxDB"
