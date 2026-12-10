# Home Assistant and the API

[← Documentation](README.md)

Settings › **API token** makes a read-only token for your journal (shown once). The address on that
page, `/api/v1/summary`, answers with the bean on Home, its grams left and your last shot as JSON.

A REST sensor in Home Assistant:

```yaml
rest:
  - resource: http://coffee-nerd.local:3000/api/v1/summary
    headers:
      Authorization: !secret coffee_nerd_token # "Bearer cn_…"
    scan_interval: 300
    sensor:
      - name: Coffee left
        value_template: "{{ value_json.bean.gramsLeft }}"
        unit_of_measurement: g
      - name: Last shot
        value_template: "{{ value_json.lastShot.brewedAt }}"
        device_class: timestamp
```

Making a new token revokes the old one. Resetting a password on the server
([accounts and passwords](accounts-and-passwords.md#a-lockout)) revokes it too.
