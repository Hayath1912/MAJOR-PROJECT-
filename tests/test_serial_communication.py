"""Unit tests for serial_communication.py telemetry parsing."""

from src.serial_communication import parse_telemetry_line


def test_parse_valid_telemetry_packet():
    line = (
        '{"type":"telemetry","millis":4000,"temperature_c":27.8,'
        '"humidity_percent":52.1,"mq135_analog_raw_0_1023":485,'
        '"gp2y1010_analog_raw_0_1023":620,"gp2y1010_relative_dust_index":35.4}'
    )
    parsed = parse_telemetry_line(line)
    assert parsed is not None
    assert parsed["type"] == "telemetry"
    assert parsed["temperature_c"] == 27.8
    assert parsed["mq135_analog_raw_0_1023"] == 485.0
    assert parsed["gp2y1010_relative_dust_index"] == 35.4


def test_parse_rejects_malformed_or_incomplete_packets():
    assert parse_telemetry_line("") is None
    assert parse_telemetry_line("not-json") is None
    assert parse_telemetry_line('{"type":"telemetry","temperature_c":25.0}') is None
    assert (
        parse_telemetry_line(
            '{"type":"telemetry","temperature_c":null,"humidity_percent":50,'
            '"mq135_analog_raw_0_1023":200,"gp2y1010_analog_raw_0_1023":800,'
            '"gp2y1010_relative_dust_index":10}'
        )
        is None
    )
