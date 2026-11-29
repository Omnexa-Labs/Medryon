//! RabbitMQ topic-exchange publisher (`medapp.events`, routing key = event type) with
//! publisher confirms. Connects lazily and reconnects after a failure, so a worker that
//! started before the broker recovers on the next publish.

use lapin::options::{BasicPublishOptions, ExchangeDeclareOptions};
use lapin::types::FieldTable;
use lapin::{BasicProperties, Channel, Connection, ConnectionProperties, ExchangeKind};
use tokio::sync::Mutex;

pub const EXCHANGE: &str = "medapp.events";
pub const DLX: &str = "medapp.events.dlx";

pub struct EventBus {
    url: String,
    channel: Mutex<Option<(Connection, Channel)>>,
}

impl EventBus {
    pub fn new(url: &str) -> Self {
        EventBus {
            url: url.into(),
            channel: Mutex::new(None),
        }
    }

    async fn connect(&self) -> Result<(Connection, Channel), String> {
        let properties = ConnectionProperties::default()
            .with_executor(tokio_executor_trait::Tokio::current())
            .with_reactor(tokio_reactor_trait::Tokio);
        let connection = Connection::connect(&self.url, properties)
            .await
            .map_err(|e| format!("amqp connect: {e}"))?;
        let channel = connection
            .create_channel()
            .await
            .map_err(|e| format!("amqp channel: {e}"))?;
        channel
            .confirm_select(Default::default())
            .await
            .map_err(|e| format!("amqp confirm: {e}"))?;
        let durable = ExchangeDeclareOptions {
            durable: true,
            ..Default::default()
        };
        channel
            .exchange_declare(
                EXCHANGE,
                ExchangeKind::Topic,
                durable,
                FieldTable::default(),
            )
            .await
            .map_err(|e| format!("amqp exchange: {e}"))?;
        channel
            .exchange_declare(DLX, ExchangeKind::Fanout, durable, FieldTable::default())
            .await
            .map_err(|e| format!("amqp dlx: {e}"))?;
        Ok((connection, channel))
    }

    /// Publish and wait for the broker's confirmation. Messages are persistent so an
    /// acknowledged event survives a broker restart (the outbox then marks it published).
    pub async fn publish(
        &self,
        routing_key: &str,
        message_id: &str,
        body: Vec<u8>,
    ) -> Result<(), String> {
        let mut guard = self.channel.lock().await;
        let healthy = guard
            .as_ref()
            .is_some_and(|(c, ch)| c.status().connected() && ch.status().connected());
        if !healthy {
            *guard = Some(self.connect().await?);
        }
        let (_, channel) = guard.as_ref().expect("connected");
        let properties = BasicProperties::default()
            .with_content_type("application/json".into())
            .with_message_id(message_id.into())
            .with_delivery_mode(2);
        let result = async {
            let confirm = channel
                .basic_publish(
                    EXCHANGE,
                    routing_key,
                    BasicPublishOptions::default(),
                    &body,
                    properties,
                )
                .await
                .map_err(|e| format!("amqp publish: {e}"))?
                .await
                .map_err(|e| format!("amqp confirm: {e}"))?;
            if confirm.is_nack() {
                return Err("amqp publish not acknowledged".to_string());
            }
            Ok(())
        }
        .await;
        if result.is_err() {
            *guard = None;
        }
        result
    }

    pub async fn close(&self) {
        if let Some((connection, _)) = self.channel.lock().await.take() {
            let _ = connection.close(200, "worker stopping").await;
        }
    }
}
