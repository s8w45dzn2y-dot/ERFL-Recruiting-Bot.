
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType
} = require('discord.js');

const GUILD_ID = '1586236768318128252';
const COACH_ROLE_NAME = 'Coach';

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

let recruitingChannelId = null;
const applications = new Map();

const commands = [
  new SlashCommandBuilder()
    .setName('setup-recruiting')
    .setDescription('Set the recruiting application channel')
    .addChannelOption(option =>
      option.setName('channel')
        .setDescription('Application channel')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('apply')
    .setDescription('Submit a recruiting application')
    .addStringOption(option =>
      option.setName('player')
        .setDescription('Player name')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('position')
        .setDescription('Football position')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('team')
        .setDescription('Current team')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('stats')
        .setDescription('Player stats')
        .setRequired(false)
    )
].map(command => command.toJSON());

async function isCoach(interaction) {
  if (!interaction.guild) return false;

  const member = await interaction.guild.members.fetch(
    interaction.user.id
  );

  const roles = await interaction.guild.roles.fetch();

  const coachRole = roles.find(
    role => role.name.toLowerCase() === COACH_ROLE_NAME.toLowerCase()
  );

  return !!coachRole && member.roles.cache.has(coachRole.id);
}

function applicationEmbed(app) {
  return new EmbedBuilder()
    .setColor(0xCC0000)
    .setTitle('ERFL Recruiting Application')
    .addFields(
      { name: 'Player', value: app.player, inline: true },
      { name: 'Position', value: app.position, inline: true },
      { name: 'Current Team', value: app.team, inline: true },
      { name: 'Stats', value: app.stats || 'Not provided' },
      { name: 'Status', value: app.status }
    )
    .setFooter({ text: 'ERFL Recruiting' });
}

function offerButtons(id) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`accept_${id}`)
      .setLabel('Accept Offer')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`decline_${id}`)
      .setLabel('Decline Offer')
      .setStyle(ButtonStyle.Danger)
  );
}

function reviewButtons(id, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`offer_${id}`)
      .setLabel('Send Offer')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled)
  );
}

async function updateReview(app) {
  try {
    const channel = await client.channels.fetch(app.channelId);
    const message = await channel.messages.fetch(app.messageId);

    await message.edit({
      embeds: [applicationEmbed(app)],
      components: [reviewButtons(app.id, true)]
    });
  } catch (error) {
    console.log('Could not update application post.');
  }
}

client.once('ready', async () => {
  console.log(`${client.user.tag} is online!`);

  const rest = new REST({ version: '10' })
    .setToken(process.env.DISCORD_TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(client.user.id, GUILD_ID),
    { body: commands }
  );

  console.log('ERFL commands registered!');
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isChatInputCommand()) {

      if (interaction.commandName === 'setup-recruiting') {
        if (!await isCoach(interaction)) {
          return interaction.reply({
            content: 'Only coaches can set up recruiting.',
            ephemeral: true
          });
        }

        recruitingChannelId =
          interaction.options.getChannel('channel').id;

        return interaction.reply({
          content: 'ERFL recruiting channel has been set!',
          ephemeral: true
        });
      }

      if (interaction.commandName === 'apply') {
        if (!recruitingChannelId) {
          return interaction.reply({
            content: 'Recruiting has not been set up yet.',
            ephemeral: true
          });
        }

        const channel = await client.channels.fetch(
          recruitingChannelId
        );

        const id = Date.now().toString(36);

        const app = {
          id,
          userId: interaction.user.id,
          player: interaction.options.getString('player'),
          position: interaction.options.getString('position'),
          team: interaction.options.getString('team'),
          stats: interaction.options.getString('stats'),
          status: 'Pending',
          channelId: recruitingChannelId
        };

        applications.set(id, app);

        const message = await channel.send({
          embeds: [applicationEmbed(app)],
          components: [reviewButtons(id)]
        });

        app.messageId = message.id;

        return interaction.reply({
          content: 'Your ERFL application has been submitted!',
          ephemeral: true
        });
      }
    }

    if (interaction.isButton()) {
      const [action, id] = interaction.customId.split('_');
      const app = applications.get(id);

      if (!app) {
        return interaction.reply({
          content: 'Application not found. It may have expired.',
          ephemeral: true
        });
      }

      if (action === 'offer') {
        if (!await isCoach(interaction)) {
          return interaction.reply({
            content: 'Only coaches can send offers.',
            ephemeral: true
          });
        }

        if (app.status !== 'Pending') {
          return interaction.reply({
            content: 'This application already has an offer.',
            ephemeral: true
          });
        }

        const player = await client.users.fetch(app.userId);

        await player.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xCC0000)
              .setTitle('ERFL OFFICIAL PLAYER OFFER')
              .setDescription(
                `Congratulations ${app.player}! ${interaction.guild.name} is offering you a roster spot.`
              )
              .addFields(
                { name: 'Position', value: app.position, inline: true },
                { name: 'Team', value: app.team, inline: true },
                { name: 'League', value: 'ERFL' }
              )
          ],
          components: [offerButtons(id)]
        });

        app.status = 'Offer Sent';
        await updateReview(app);

        return interaction.reply({
          content: 'Offer sent privately to the player!',
          ephemeral: true
        });
      }

      if (action === 'accept' || action === 'decline') {
        if (interaction.user.id !== app.userId) {
          return interaction.reply({
            content: 'This offer belongs to another player.',
            ephemeral: true
          });
        }

        if (app.status !== 'Offer Sent') {
          return interaction.reply({
            content: 'This offer is no longer active.',
            ephemeral: true
          });
        }

        app.status = action === 'accept' ? 'Accepted' : 'Declined';

        await interaction.update({
          embeds: [
            new EmbedBuilder()
              .setColor(action === 'accept' ? 0x00AA00 : 0xCC0000)
              .setTitle('ERFL OFFER RESPONSE')
              .setDescription(
                action === 'accept'
                  ? 'You accepted your ERFL offer!'
                  : 'You declined your ERFL offer.'
              )
          ],
          components: []
        });

        await updateReview(app);
      }
    }
  } catch (error) {
    console.error(error);

    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: 'Something went wrong. Please try again.',
        ephemeral: true
      });
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
